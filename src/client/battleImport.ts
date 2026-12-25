export interface PreparedScreenshot {
  originalUrl: string;
  processedDataUrl: string;
}

function readScreenshot(file: File): Promise<ImageBitmap> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
    throw new Error('请选择 PNG、JPG 或 WebP 图片。');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('截图大小不能超过 12MB。');
  }
  return createImageBitmap(file).catch(() => {
    throw new Error('无法读取这张图片，请换一张截图。');
  });
}

/**
 * Battle Analysis 截图预处理：等比放大、转灰度，并把深色游戏面板转成深字浅底，
 * 让本机 Tesseract 更容易读取标签与数字。只作为识别建议，不直接保存。
 */
export async function prepareBattleScreenshot(file: File): Promise<PreparedScreenshot> {
  const originalUrl = URL.createObjectURL(file);
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await readScreenshot(file);
    if (bitmap.width * bitmap.height > 40_000_000) {
      throw new Error('截图尺寸过大，请裁成只含 Battle Analysis 面板后再上传。');
    }
    const scale = Math.max(1, Math.min(2.5, 1000 / bitmap.width));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('浏览器无法创建 canvas，请改用 Edge 或 Chrome。');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    const image = ctx.getImageData(0, 0, width, height);
    const data = image.data;
    let total = 0;
    const pixels = width * height;
    for (let index = 0; index < data.length; index += 4) {
      total += data[index]! * 0.299 + data[index + 1]! * 0.587 + data[index + 2]! * 0.114;
    }
    const invert = total / Math.max(1, pixels) < 128;
    for (let index = 0; index < data.length; index += 4) {
      const gray =
        data[index]! * 0.299 + data[index + 1]! * 0.587 + data[index + 2]! * 0.114;
      let value = invert ? 255 - gray : gray;
      value = Math.max(0, Math.min(255, (value - 128) * 1.35 + 128));
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
      data[index + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    return { originalUrl, processedDataUrl: canvas.toDataURL('image/png') };
  } catch (error) {
    URL.revokeObjectURL(originalUrl);
    throw error;
  } finally {
    bitmap?.close();
  }
}

/** 背包等其它截图：只做尺寸/格式校验并返回原图，槽位裁剪在背包导入组件中完成。 */
export async function readPlainScreenshot(file: File): Promise<{
  originalUrl: string;
  bitmap: ImageBitmap;
}> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
    throw new Error('请选择 PNG、JPG 或 WebP 图片。');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('截图大小不能超过 16MB。');
  }
  const bitmap = await readScreenshot(file);
  if (bitmap.width * bitmap.height > 40_000_000) {
    bitmap.close();
    throw new Error('截图尺寸过大，请裁成只含背包物品格后再上传。');
  }
  return { originalUrl: URL.createObjectURL(file), bitmap };
}
