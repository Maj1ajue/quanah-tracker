export interface PreparedExpScreenshot {
  originalUrl: string;
  processedDataUrl: string;
  crop: { x: number; y: number; width: number; height: number };
  scale: number;
}

function isYellow(r: number, g: number, b: number): boolean {
  return r > 150 && g > 150 && b < 115 && r + g > 360;
}

function isInputWhite(r: number, g: number, b: number): boolean {
  return r > 226 && g > 226 && b > 205;
}

/**
 * 在浏览器里把截图整理成 OCR 更容易读取的黑字白底图。
 * 优先寻找一条横向的亮黄/黄绿色条（经验条），只保留该条带；
 * 找不到时使用整张图，交给 OCR，界面会提示玩家对照原图确认。
 */
export async function prepareExpScreenshot(
  file: File,
): Promise<PreparedExpScreenshot> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
    throw new Error('请选择 PNG、JPG 或 WebP 图片。');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('截图大小不能超过 12MB。');
  }
  const originalUrl = URL.createObjectURL(file);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    URL.revokeObjectURL(originalUrl);
    throw new Error('无法读取这张图片，请换一张截图。');
  }
  try {
    if (bitmap.width * bitmap.height > 40_000_000) {
      throw new Error('截图尺寸过大，请裁成只含经验值条的一小段再上传。');
    }
    const width = bitmap.width;
    const height = bitmap.height;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('浏览器无法创建 canvas，请改用 Edge 或 Chrome。');
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, width, height).data;

    const rowYellow = new Int32Array(height);
    const rowWhite = new Int32Array(height);
    for (let y = 0; y < height; y += 1) {
      let yellow = 0;
      let white = 0;
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        const r = data[offset]!;
        const g = data[offset + 1]!;
        const b = data[offset + 2]!;
        if (isYellow(r, g, b)) yellow += 1;
        if (isInputWhite(r, g, b)) white += 1;
      }
      rowYellow[y] = yellow;
      rowWhite[y] = white;
    }

    const bands: { start: number; end: number; yellow: number; white: number }[] = [];
    let start = -1;
    let yellowSum = 0;
    let whiteSum = 0;
    for (let y = 0; y <= height; y += 1) {
      const qualifies =
        y < height &&
        rowYellow[y]! > width * 0.1 &&
        rowWhite[y]! > width * 0.006;
      if (qualifies) {
        if (start < 0) {
          start = y;
          yellowSum = 0;
          whiteSum = 0;
        }
        yellowSum += rowYellow[y]!;
        whiteSum += rowWhite[y]!;
      } else if (start >= 0) {
        const bandHeight = y - start;
        if (bandHeight >= 6 && bandHeight <= 130) {
          bands.push({ start, end: y, yellow: yellowSum, white: whiteSum });
        }
        start = -1;
      }
    }
    const best = bands.sort(
      (a, b) => b.yellow * b.white - a.yellow * a.white,
    )[0];

    let cropX = 0;
    let cropY = 0;
    let cropWidth = width;
    let cropHeight = height;
    if (best) {
      let yMin = height;
      let yMax = 0;
      let xMin = width;
      let xMax = 0;
      for (let y = best.start; y < best.end; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const offset = (y * width + x) * 4;
          if (
            isYellow(
              data[offset]!,
              data[offset + 1]!,
              data[offset + 2]!,
            ) ||
            isInputWhite(
              data[offset]!,
              data[offset + 1]!,
              data[offset + 2]!,
            )
          ) {
            yMin = Math.min(yMin, y);
            yMax = Math.max(yMax, y);
            xMin = Math.min(xMin, x);
            xMax = Math.max(xMax, x);
          }
        }
      }
      cropX = Math.max(0, xMin - 3);
      cropY = Math.max(0, yMin - 3);
      cropWidth = Math.min(width, xMax + 4) - cropX;
      cropHeight = Math.min(height, yMax + 4) - cropY;
    }

    const mask = document.createElement('canvas');
    mask.width = cropWidth;
    mask.height = cropHeight;
    const maskCtx = mask.getContext('2d');
    if (!maskCtx) throw new Error('浏览器无法创建图片处理画布。');
    const maskImage = maskCtx.createImageData(cropWidth, cropHeight);
    for (let y = 0; y < cropHeight; y += 1) {
      for (let x = 0; x < cropWidth; x += 1) {
        const source = ((cropY + y) * width + (cropX + x)) * 4;
        const target = (y * cropWidth + x) * 4;
        const whiteText = isInputWhite(
          data[source]!,
          data[source + 1]!,
          data[source + 2]!,
        );
        const value = whiteText ? 0 : 255;
        maskImage.data[target] = value;
        maskImage.data[target + 1] = value;
        maskImage.data[target + 2] = value;
        maskImage.data[target + 3] = 255;
      }
    }
    maskCtx.putImageData(maskImage, 0, 0);

    const scale = Math.max(2, Math.min(5, Math.round(72 / cropHeight)));
    const padding = 24;
    const output = document.createElement('canvas');
    output.width = cropWidth * scale + padding * 2;
    output.height = cropHeight * scale + padding * 2;
    const outCtx = output.getContext('2d');
    if (!outCtx) throw new Error('浏览器无法创建 OCR 输出画布。');
    outCtx.fillStyle = '#ffffff';
    outCtx.fillRect(0, 0, output.width, output.height);
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(
      mask,
      0,
      0,
      cropWidth,
      cropHeight,
      padding,
      padding,
      cropWidth * scale,
      cropHeight * scale,
    );
    const processedDataUrl = output.toDataURL('image/png');
    return {
      originalUrl,
      processedDataUrl,
      crop: { x: cropX, y: cropY, width: cropWidth, height: cropHeight },
      scale,
    };
  } catch (error) {
    URL.revokeObjectURL(originalUrl);
    throw error;
  } finally {
    bitmap.close();
  }
}
