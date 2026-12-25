import { describe, expect, it } from 'vitest'
import { createRenderer, createRendererContext, getModuleDependencies } from '../src/runtime'
import { precomputeDependencies } from '../src/precompute'
import { normalizeViteManifest } from '../src/vite'
import type { Manifest } from '../src/types'
import viteManifest from './fixtures/vite-manifest.json'

describe('precomputed dependencies', () => {
  const normalizedManifest = normalizeViteManifest(viteManifest)

  it('should precompute dependencies correctly', () => {
    const precomputed = precomputeDependencies(normalizedManifest)

    expect(precomputed).toHaveProperty('dependencies')
    expect(precomputed).toHaveProperty('entrypoints')
    expect(precomputed).toHaveProperty('modules')

    // Should have dependencies for all modules
    expect(Object.keys(precomputed.dependencies).sort()).toEqual(Object.keys(normalizedManifest).sort())

    // Should identify entry points
    expect(precomputed.entrypoints).toContain('../packages/nuxt3/src/app/entry.ts')
  })

  it('should work with precomputed data instead of manifest', async () => {
    const precomputed = precomputeDependencies(normalizedManifest)

    // Create renderer with precomputed data (no manifest needed!)
    const renderer = createRenderer(() => ({}), {
      precomputed,
      renderToString: () => '<div>test</div>',
      buildAssetsURL: id => `/_nuxt/${id}`,
    })

    const result = await renderer.renderToString({
      modules: new Set(['pages/index.vue']),
    })

    expect(result.renderStyles().includes('index.css')).toBe(true)
    expect(result.renderScripts().includes('entry.mjs')).toBe(true)
  })

  it('should produce same results as manifest-based approach', async () => {
    const precomputed = precomputeDependencies(normalizedManifest)

    // Renderer with manifest (legacy)
    const manifestRenderer = createRenderer(() => ({}), {
      manifest: normalizedManifest,
      renderToString: () => '<div>test</div>',
      buildAssetsURL: id => `/_nuxt/${id}`,
    })

    // Renderer with precomputed data
    const precomputedRenderer = createRenderer(() => ({}), {
      precomputed,
      renderToString: () => '<div>test</div>',
      buildAssetsURL: id => `/_nuxt/${id}`,
    })

    const modules = new Set(['pages/index.vue'])

    const manifestResult = await manifestRenderer.renderToString({ modules })
    const precomputedResult = await precomputedRenderer.renderToString({ modules })

    // Should produce identical output
    expect(precomputedResult.renderStyles()).toBe(manifestResult.renderStyles())
    expect(precomputedResult.renderScripts()).toBe(manifestResult.renderScripts())
    expect(precomputedResult.renderResourceHints()).toBe(manifestResult.renderResourceHints())
  })

  it('should produce same results as manifest-based approach when dynamicImports are present', async () => {
    const manifest: Manifest = {
      'pages/index.vue': {
        file: 'index.mjs',
        isEntry: true,
        resourceType: 'script',
        module: true,
        preload: true,
        imports: ['vendor.mjs'],
        dynamicImports: ['components/lazy.vue'],
        css: ['index.css'],
      },
      'vendor.mjs': {
        file: 'vendor.mjs',
        resourceType: 'script',
        module: true,
        preload: true,
      },
      'index.css': {
        file: 'index.css',
        resourceType: 'style',
        preload: true,
        prefetch: true,
      },
      'components/lazy.vue': {
        file: 'lazy.mjs',
        resourceType: 'script',
        module: true,
        preload: true,
        prefetch: true,
        imports: ['vendor.mjs'],
        css: ['lazy.css'],
      },
      'lazy.css': {
        file: 'lazy.css',
        resourceType: 'style',
        preload: true,
        prefetch: true,
      },
    }

    const precomputed = precomputeDependencies(manifest)

    const manifestRenderer = createRenderer(() => ({}), {
      manifest,
      renderToString: () => '<div>test</div>',
      buildAssetsURL: id => `/_nuxt/${id}`,
    })

    const precomputedRenderer = createRenderer(() => ({}), {
      precomputed,
      renderToString: () => '<div>test</div>',
      buildAssetsURL: id => `/_nuxt/${id}`,
    })

    const modules = new Set(['pages/index.vue'])

    const manifestResult = await manifestRenderer.renderToString({ modules })
    const precomputedResult = await precomputedRenderer.renderToString({ modules })

    expect(manifestResult.renderResourceHints()).toContain('lazy.mjs')
    expect(precomputedResult.renderStyles()).toBe(manifestResult.renderStyles())
    expect(precomputedResult.renderScripts()).toBe(manifestResult.renderScripts())
    expect(precomputedResult.renderResourceHints()).toBe(manifestResult.renderResourceHints())
  })

  it('should not hoist nested dynamic imports into the entry prefetch set', async () => {
    const chunk = (file: string, extra: Partial<Manifest[string]> = {}): Manifest[string] => ({
      file,
      resourceType: 'script',
      module: true,
      prefetch: true,
      preload: true,
      ...extra,
    })

    const manifest: Manifest = {
      entry: chunk('entry.js', { isEntry: true, imports: ['app'] }),
      app: chunk('app.js', { imports: ['loader'] }),
      loader: chunk('loader.js', { dynamicImports: ['step'] }),
      step: chunk('step.js'),
    }

    const manifestRenderer = createRenderer(() => ({}), {
      manifest,
      renderToString: () => '<div>test</div>',
      buildAssetsURL: id => `/_nuxt/${id}`,
    })

    const precomputedRenderer = createRenderer(() => ({}), {
      precomputed: precomputeDependencies(manifest),
      renderToString: () => '<div>test</div>',
      buildAssetsURL: id => `/_nuxt/${id}`,
    })

    const manifestResult = await manifestRenderer.renderToString({})
    const precomputedResult = await precomputedRenderer.renderToString({})

    expect(manifestResult.renderResourceHints()).not.toContain('step.js')
    expect(precomputedResult.renderResourceHints()).toBe(manifestResult.renderResourceHints())
  })

  it('should order the styles of imported chunks before the importer\'s own styles', async () => {
    const manifest: Manifest = {
      'entry.js': { file: 'entry.js', resourceType: 'script', isEntry: true, css: ['entry.css'], dynamicImports: ['page.vue'] },
      'page.vue': { file: 'page.js', resourceType: 'script', isDynamicEntry: true, css: ['page.css'], imports: ['entry.js', '_shared.js'] },
      '_shared.js': { file: 'shared.js', resourceType: 'script', css: ['shared.css'], imports: ['entry.js'] },
      'entry.css': { file: 'entry.css', resourceType: 'style' },
      'page.css': { file: 'page.css', resourceType: 'style' },
      'shared.css': { file: 'shared.css', resourceType: 'style' },
    }
    const precomputed = precomputeDependencies(manifest)
    const context = createRendererContext({ manifest })
    expect(Object.keys(precomputed.dependencies['page.vue']!.styles)).toEqual(['entry.css', 'shared.css', 'page.css'])
    expect(Object.keys(getModuleDependencies('page.vue', context).styles)).toEqual(['entry.css', 'shared.css', 'page.css'])

    for (const options of [{ manifest }, { precomputed }]) {
      const renderer = createRenderer(() => ({}), { ...options, renderToString: () => '', buildAssetsURL: id => `/_nuxt/${id}` })
      const result = await renderer.renderToString({ modules: new Set(['page.vue']) })
      expect([...result.renderStyles().matchAll(/href="([^"]+)"/g)].map(m => m[1])).toEqual(['/_nuxt/entry.css', '/_nuxt/shared.css', '/_nuxt/page.css'])
    }
  })

  it('should preserve sibling import order and keep duplicate or diamond stylesheets at their earlier position', () => {
    const manifest: Manifest = {
      'page.vue': { file: 'page.js', resourceType: 'script', css: ['page.css', 'common.css'], imports: ['_first.js', '_second.js'] },
      '_first.js': { file: 'first.js', resourceType: 'script', css: ['common.css', 'first.css'], imports: ['_leaf.js'] },
      '_second.js': { file: 'second.js', resourceType: 'script', css: ['second.css'], imports: ['_leaf.js', '_first.js'] },
      '_leaf.js': { file: 'leaf.js', resourceType: 'script', css: ['leaf.css'] },
      'page.css': { file: 'page.css', resourceType: 'style' },
      'common.css': { file: 'common.css', resourceType: 'style' },
      'first.css': { file: 'first.css', resourceType: 'style' },
      'second.css': { file: 'second.css', resourceType: 'style' },
      'leaf.css': { file: 'leaf.css', resourceType: 'style' },
    }
    const precomputed = precomputeDependencies(manifest)
    const context = createRendererContext({ manifest })
    const expected = ['leaf.css', 'common.css', 'first.css', 'second.css', 'page.css']
    expect(Object.keys(precomputed.dependencies['page.vue']!.styles)).toEqual(expected)
    expect(Object.keys(getModuleDependencies('page.vue', context).styles)).toEqual(expected)

    const independentSiblings: Manifest = {
      ...manifest,
      'page.vue': { ...manifest['page.vue']!, imports: ['_second.js', '_first.js'] },
      '_second.js': { ...manifest['_second.js']!, imports: ['_leaf.js'] },
    }
    const siblingOrder = ['leaf.css', 'second.css', 'common.css', 'first.css', 'page.css']
    expect(Object.keys(precomputeDependencies(independentSiblings).dependencies['page.vue']!.styles)).toEqual(siblingOrder)
    expect(Object.keys(getModuleDependencies('page.vue', createRendererContext({ manifest: independentSiblings })).styles)).toEqual(siblingOrder)
  })

  it('should not include dynamic import styles in the importer\'s own styles', () => {
    const manifest: Manifest = {
      'page.vue': { file: 'page.js', resourceType: 'script', css: ['page.css'], imports: ['_shared.js'], dynamicImports: ['_lazy.js'] },
      '_shared.js': { file: 'shared.js', resourceType: 'script', css: ['shared.css'] },
      '_lazy.js': { file: 'lazy.js', resourceType: 'script', css: ['lazy.css'], imports: ['_lazy-dep.js'] },
      '_lazy-dep.js': { file: 'lazy-dep.js', resourceType: 'script', css: ['lazy-dep.css'] },
      'page.css': { file: 'page.css', resourceType: 'style' },
      'shared.css': { file: 'shared.css', resourceType: 'style' },
      'lazy.css': { file: 'lazy.css', resourceType: 'style' },
      'lazy-dep.css': { file: 'lazy-dep.css', resourceType: 'style' },
    }
    const precomputed = precomputeDependencies(manifest)
    const context = createRendererContext({ manifest })
    expect(Object.keys(precomputed.dependencies['page.vue']!.styles)).toEqual(['shared.css', 'page.css'])
    expect(Object.keys(getModuleDependencies('page.vue', context).styles)).toEqual(['shared.css', 'page.css'])
    expect(Object.keys(precomputed.dependencies['_lazy.js']!.styles)).toEqual(['lazy-dep.css', 'lazy.css'])
  })

  it('should preserve script, preload, and prefetch ordering when reordering styles', () => {
    const manifest: Manifest = {
      'page.vue': {
        file: 'page.js',
        resourceType: 'script',
        module: true,
        preload: true,
        sideEffects: true,
        css: ['page.css'],
        assets: ['page.png'],
        imports: ['_shared.js'],
      },
      '_shared.js': {
        file: 'shared.js',
        resourceType: 'script',
        module: true,
        preload: true,
        css: ['shared.css'],
        assets: ['shared.png'],
      },
      'page.css': { file: 'page.css', resourceType: 'style', preload: true, prefetch: true },
      'shared.css': { file: 'shared.css', resourceType: 'style', preload: true, prefetch: true },
      'page.png': { file: 'page.png', resourceType: 'image', preload: true, prefetch: true },
      'shared.png': { file: 'shared.png', resourceType: 'image', preload: true, prefetch: true },
    }
    const deps = precomputeDependencies(manifest).dependencies['page.vue']!
    expect(Object.keys(deps.styles)).toEqual(['shared.css', 'page.css'])
    expect(Object.keys(deps.scripts)).toEqual(['page.vue'])
    expect(Object.keys(deps.preload)).toEqual(['page.vue', 'page.css', 'page.png', '_shared.js', 'shared.css', 'shared.png'])
    expect(Object.keys(deps.prefetch)).toEqual(['page.css', 'page.png', 'shared.css', 'shared.png'])
  })

  it('should preserve import order between external modules and cycle members for styles', async () => {
    const entries: Manifest = {
      'a.js': { file: 'a.js', resourceType: 'script', css: ['a.css'], imports: ['ext-before.js', 'b.js'] },
      'b.js': { file: 'b.js', resourceType: 'script', css: ['b.css'], imports: ['a.js', 'ext-after.js'] },
      'ext-before.js': { file: 'ext-before.js', resourceType: 'script', css: ['ext-before.css'] },
      'ext-after.js': { file: 'ext-after.js', resourceType: 'script', css: ['ext-after.css'] },
      'a.css': { file: 'a.css', resourceType: 'style' },
      'b.css': { file: 'b.css', resourceType: 'style' },
      'ext-before.css': { file: 'ext-before.css', resourceType: 'style' },
      'ext-after.css': { file: 'ext-after.css', resourceType: 'style' },
    }
    const orders = [
      Object.keys(entries),
      ['b.js', 'ext-after.js', 'a.js', 'ext-before.js', 'a.css', 'b.css', 'ext-before.css', 'ext-after.css'],
    ]

    for (const order of orders) {
      const manifest: Manifest = Object.fromEntries(order.map(id => [id, entries[id]!]))
      const precomputed = precomputeDependencies(manifest)
      const context = createRendererContext({ manifest })
      expect(Object.keys(precomputed.dependencies['a.js']!.styles)).toEqual(['ext-before.css', 'ext-after.css', 'b.css', 'a.css'])
      expect(Object.keys(getModuleDependencies('a.js', context).styles)).toEqual(['ext-before.css', 'ext-after.css', 'b.css', 'a.css'])
      expect(Object.keys(precomputed.dependencies['b.js']!.styles)).toEqual(['ext-before.css', 'a.css', 'ext-after.css', 'b.css'])
      expect(Object.keys(getModuleDependencies('b.js', context).styles)).toEqual(['ext-before.css', 'a.css', 'ext-after.css', 'b.css'])

      for (const options of [{ manifest }, { precomputed }]) {
        const renderer = createRenderer(() => ({}), { ...options, renderToString: () => '', buildAssetsURL: id => `/_nuxt/${id}` })
        const resultA = await renderer.renderToString({ modules: new Set(['a.js']) })
        expect([...resultA.renderStyles().matchAll(/href="([^"]+)"/g)].map(m => m[1])).toEqual([
          '/_nuxt/ext-before.css',
          '/_nuxt/ext-after.css',
          '/_nuxt/b.css',
          '/_nuxt/a.css',
        ])
        const resultB = await renderer.renderToString({ modules: new Set(['b.js']) })
        expect([...resultB.renderStyles().matchAll(/href="([^"]+)"/g)].map(m => m[1])).toEqual([
          '/_nuxt/ext-before.css',
          '/_nuxt/a.css',
          '/_nuxt/ext-after.css',
          '/_nuxt/b.css',
        ])
      }
    }
  })

  it('should resolve styles for every module in an import cycle regardless of manifest order', () => {
    const entries: Manifest = {
      'a.js': { file: 'a.js', resourceType: 'script', imports: ['_shared.js'] },
      '_shared.js': { file: 'shared.js', resourceType: 'script', css: ['shared.css'], imports: ['b.js'] },
      'b.js': { file: 'b.js', resourceType: 'script', imports: ['a.js'] },
      'shared.css': { file: 'shared.css', resourceType: 'style' },
    }

    for (const order of [['a.js', '_shared.js', 'b.js', 'shared.css'], ['b.js', 'a.js', '_shared.js', 'shared.css']]) {
      const manifest: Manifest = Object.fromEntries(order.map(id => [id, entries[id]!]))
      const precomputed = precomputeDependencies(manifest)
      const context = createRendererContext({ manifest })
      for (const id of ['a.js', '_shared.js', 'b.js']) {
        expect(Object.keys(precomputed.dependencies[id]!.styles)).toEqual(['shared.css'])
        expect(Object.keys(getModuleDependencies(id, context).styles)).toEqual(['shared.css'])
      }
    }
  })

  it('should include resources imported from outside a cycle and from nested cycles', () => {
    const entries: Manifest = {
      'entry.js': { file: 'entry.js', resourceType: 'script', isEntry: true, css: ['entry.css'], imports: ['a.js'] },
      'a.js': { file: 'a.js', resourceType: 'script', sideEffects: true, css: ['a.css'], imports: ['b.js', 'leaf.js'] },
      'b.js': { file: 'b.js', resourceType: 'script', sideEffects: true, css: ['b.css'], imports: ['a.js', 'c.js'] },
      'c.js': { file: 'c.js', resourceType: 'script', css: ['c.css'], imports: ['d.js'] },
      'd.js': { file: 'd.js', resourceType: 'script', css: ['d.css'], imports: ['c.js', 'leaf.js'] },
      'leaf.js': { file: 'leaf.js', resourceType: 'script', css: ['leaf.css'] },
      'entry.css': { file: 'entry.css', resourceType: 'style' },
      'a.css': { file: 'a.css', resourceType: 'style' },
      'b.css': { file: 'b.css', resourceType: 'style' },
      'c.css': { file: 'c.css', resourceType: 'style' },
      'd.css': { file: 'd.css', resourceType: 'style' },
      'leaf.css': { file: 'leaf.css', resourceType: 'style' },
    }
    const orders = [
      Object.keys(entries),
      ['d.js', 'b.js', 'leaf.js', 'entry.js', 'c.js', 'a.js', 'leaf.css', 'a.css', 'b.css', 'c.css', 'd.css', 'entry.css'],
    ]

    for (const order of orders) {
      const manifest: Manifest = Object.fromEntries(order.map(id => [id, entries[id]!]))
      const precomputed = precomputeDependencies(manifest).dependencies
      const context = createRendererContext({ manifest })
      for (const get of [(id: string) => precomputed[id]!, (id: string) => getModuleDependencies(id, context)]) {
        expect(Object.keys(get('entry.js').styles)).toEqual(['leaf.css', 'd.css', 'c.css', 'b.css', 'a.css', 'entry.css'])
        expect(Object.keys(get('entry.js').scripts)).toEqual(['entry.js'])
        expect(Object.keys(get('a.js').styles)).toEqual(['leaf.css', 'd.css', 'c.css', 'b.css', 'a.css'])
        expect(Object.keys(get('b.js').styles)).toEqual(['leaf.css', 'a.css', 'd.css', 'c.css', 'b.css'])
        for (const id of ['a.js', 'b.js']) {
          expect(Object.keys(get(id).scripts)).toEqual([id])
        }
        expect(Object.keys(get('c.js').styles)).toEqual(['leaf.css', 'd.css', 'c.css'])
        expect(Object.keys(get('d.js').styles)).toEqual(['c.css', 'leaf.css', 'd.css'])
        for (const id of ['c.js', 'd.js']) {
          expect(Object.keys(get(id).scripts)).toEqual([])
        }
        expect(Object.keys(get('leaf.js').styles)).toEqual(['leaf.css'])
      }
    }
  })

  it('should throw error when neither manifest nor precomputed provided', () => {
    expect(() => {
      createRenderer(() => ({}), {
        renderToString: () => '<div>test</div>',
        buildAssetsURL: id => `/_nuxt/${id}`,
      })
    }).toThrow('Either manifest or precomputed data must be provided')
  })
})
