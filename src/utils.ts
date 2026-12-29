import type { ResourceMeta } from './types'

const IS_JS_RE = /\.[cm]?js(?:\?[^.]+)?$/
const HAS_EXT_RE = /[^./]\.[^./]+$/
const IS_CSS_RE = /\.(?:css|postcss|pcss|sass|scss|less|stylus|styl)(?:\?[^.]+)?$/

export function isJS(file: string): boolean {
  return IS_JS_RE.test(file) || !HAS_EXT_RE.test(file)
}

export function isCSS(file: string): boolean {
  return IS_CSS_RE.test(file)
}

const IMAGE_RE = /^(?:jpe?g|png|svg|gif|webp|avif|ico)$/
const FONT_RE = /^(?:woff2?|ttf|otf|eot)$/
const AUDIO_RE = /^(?:mp3|wav|ogg|flac|aac|m4a|wma|aiff|aif|au|raw|vox|opus)$/
const VIDEO_RE = /^(?:mp4|webm|ogv|mkv|avi|mov|flv|wmv|mpg|mpeg|m4v|3gp|3g2|mxf|rm|rmvb|asf|asx|m3u8|m3u|pls|cue)$/

const contentTypeMap: Record<string, string> = {
  ico: 'image/x-icon',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
}

export function getContentType(asType: ResourceMeta['resourceType'], extension: string): string | undefined {
  if (asType === 'font') {
    return `font/${extension}`
  }
  if (asType === 'image') {
    return contentTypeMap[extension] || `image/${extension}`
  }
}

export function getAsType(ext: string): ResourceMeta['resourceType'] {
  if (ext === 'js' || ext === 'cjs' || ext === 'mjs') {
    return 'script'
  }
  else if (ext === 'css') {
    return 'style'
  }
  else if (IMAGE_RE.test(ext)) {
    return 'image'
  }
  else if (FONT_RE.test(ext)) {
    return 'font'
  }
  else if (AUDIO_RE.test(ext)) {
    return 'audio'
  }
  else if (VIDEO_RE.test(ext)) {
    return 'video'
  }
  // not exhausting all possibilities here, but above covers common cases
}

export const parseResource = (path: string): Omit<ResourceMeta, 'file'> => {
  const chunk: Omit<ResourceMeta, 'file'> = {}

  const qIndex = path.indexOf('?')
  const end = qIndex === -1 ? path.length : qIndex
  // lastIndexOf(searchValue, fromIndex) searches backwards starting at fromIndex inclusive
  const dotIndex = path.lastIndexOf('.', end - 1)
  const extension = dotIndex === -1 || dotIndex < path.lastIndexOf('/', end - 1)
    ? ''
    : path.slice(dotIndex + 1, end)

  const asType = getAsType(extension)
  if (asType) {
    chunk.resourceType = asType

    if (asType === 'script' && extension !== 'cjs') {
      chunk.module = true
    }
  }

  if (chunk.resourceType !== 'font') {
    chunk.prefetch = true
  }

  if (chunk.resourceType === 'script' || chunk.resourceType === 'style') {
    chunk.preload = true
  }

  const contentType = getContentType(asType, extension)
  if (contentType) {
    chunk.mimeType = contentType
  }

  return chunk
}
