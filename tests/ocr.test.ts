import { describe, expect, it } from 'vitest';
import { parseExpOcrText } from '../src/server/ocr.ts';

describe('经验值截图 OCR 文本解析', () => {
  it('解析完整示例：经验值、三位小数百分比', () => {
    expect(parseExpOcrText('36,506,800,060,708 [81.516%]')).toEqual({
      expValue: 36506800060708,
      percentMillionths: 81_516_000,
    });
  });

  it('OCR 把千分位读成点或把部分字母认成数字时给出可校正建议', () => {
    expect(parseExpOcrText('26.506.800.060.708[21.516%]')).toEqual({
      expValue: 26506800060708,
      percentMillionths: 21_516_000,
    });
    expect(parseExpOcrText('O,5O0,0OO [8I.5I6%]')).toEqual({
      expValue: 500000,
      percentMillionths: 81_516_000,
    });
  });

  it('空白或无法解析时返回空值，不把错误结果当成有效值', () => {
    expect(parseExpOcrText('')).toEqual({
      expValue: null,
      percentMillionths: null,
    });
    expect(parseExpOcrText('abc')).toEqual({
      expValue: null,
      percentMillionths: null,
    });
    expect(parseExpOcrText('123456 [199.5%]').percentMillionths).toBeNull();
  });
});
