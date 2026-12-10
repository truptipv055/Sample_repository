export const MAX_SCREENSHOT_BYTES = 1_000_000
export const MAX_VIDEO_BYTES = 10_000_000

const createJpegBlob = (canvas, quality) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => {
    if (blob) {
      resolve(blob)
    } else {
      reject(new Error('The browser could not encode this screenshot. Try another image.'))
    }
  }, 'image/jpeg', quality)
})

export const compressScreenshot = async (file) => {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPG, PNG, or WebP screenshot.')
  }

  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('The selected image could not be opened. Try a JPG, PNG, or WebP screenshot.')
  }

  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Screenshot compression is not supported by this browser.')

    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

    let blob
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const quality = Math.max(0.45, 0.88 - attempt * 0.055)
      blob = await createJpegBlob(canvas, quality)
      if (blob.size <= MAX_SCREENSHOT_BYTES) {
        return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'screenshot'}.jpg`, {
          type: 'image/jpeg',
          lastModified: Date.now(),
        })
      }

      if (attempt === 3 || attempt === 7 || attempt === 10) {
        canvas.width = Math.max(1, Math.round(canvas.width * 0.82))
        canvas.height = Math.max(1, Math.round(canvas.height * 0.82))
        context.fillStyle = '#fff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      }
    }

    throw new Error('This screenshot is still over 1 MB after compression. Crop it and try again.')
  } finally {
    bitmap.close()
  }
}

export const isSupportedVideo = (file) => {
  const supportedTypes = ['video/mp4', 'video/webm', 'video/quicktime']
  const supportedExtensions = /\.(mp4|webm|mov)$/i
  return supportedTypes.includes(file.type) || (!file.type && supportedExtensions.test(file.name))
}
