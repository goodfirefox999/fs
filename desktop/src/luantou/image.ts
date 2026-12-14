/**
 * 底图导入：在本机读文件、降采样、转 data URL。
 *
 * 底图只存本机（标注层 JSON 落在 userData / localStorage），不上传。
 * 降采样到长边 1600 像素以内：标注只需要看清墙线，原图分辨率再高也只是占体积。
 */

/** 长边上限（像素）。 */
export const MAX_IMAGE_SIDE = 1600
/** data URL 字符数上限：超过就不导入，提示用户换小一点的图。 */
export const MAX_IMAGE_DATA_URL = 6 * 1024 * 1024

export interface LoadedImage {
  name: string
  width: number
  height: number
  dataUrl: string
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('图片无法解码，请换 PNG / JPEG 格式'))
    image.src = src
  })
}

export async function loadImageFile(file: File): Promise<LoadedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('只支持图片文件')
  }
  const original = await readAsDataUrl(file)
  const image = await loadImage(original)
  const side = Math.max(image.naturalWidth, image.naturalHeight)
  const ratio = side > MAX_IMAGE_SIDE ? MAX_IMAGE_SIDE / side : 1
  const width = Math.max(1, Math.round(image.naturalWidth * ratio))
  const height = Math.max(1, Math.round(image.naturalHeight * ratio))

  let dataUrl = original
  if (ratio < 1) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('当前环境不支持画布，无法降采样')
    context.drawImage(image, 0, 0, width, height)
    // JPEG 体积小得多；透明底图（PNG）保留透明通道
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
    dataUrl = canvas.toDataURL(type, 0.85)
  }
  if (dataUrl.length > MAX_IMAGE_DATA_URL) {
    throw new Error('图片体积超出上限，请先压缩后再导入')
  }
  return { name: file.name, width, height, dataUrl }
}
