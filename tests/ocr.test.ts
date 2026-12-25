import { describe, expect, it } from 'vitest';
import {
  parseBattleAnalysisOcrText,
  parseDurationTextToSeconds,
  parseExpOcrText,
  parseQuantityOcrText,
} from '../src/server/ocr.ts';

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

describe('Battle Analysis 截图 OCR 文本解析', () => {
  it('读取用时、击杀、经验、金币，并清洗大数字分隔符与 OCR 混淆字符', () => {
    const raw = [
      'BATTLE ANALYSIS',
      'Battle Duration 00:05:12',
      'Enemies Defeated 1,234',
      'EXP Acquired 36.506.800.060.708',
      'Mesos Acquired 18,995,422',
      'Total Damage 123,456,789,012',
      'Average Damage 12,345,678',
      'Average EXP 6,789,012',
    ].join('\n');
    expect(parseBattleAnalysisOcrText(raw)).toEqual({
      battleDurationSeconds: 312,
      enemiesDefeated: 1234,
      expAcquired: 36_506_800_060_708,
      mesosAcquired: 18_995_422,
    });
  });

  it('支持标签与数值分两行、不同用时写法，以及 OCR 数字字母混淆', () => {
    const raw = [
      'Battle Duration',
      '3 min 25 sec',
      'Enemies Defeated',
      'O,5OO',
      'EXP Acquired 12O,000',
      'Mesos Acquired 1O0,000,000',
    ].join('\n');
    expect(parseBattleAnalysisOcrText(raw)).toEqual({
      battleDurationSeconds: 205,
      enemiesDefeated: 500,
      expAcquired: 120_000,
      mesosAcquired: 100_000_000,
    });
  });

  it('缺字段 / 空白 / 无关项不会产生错误建议值', () => {
    expect(parseBattleAnalysisOcrText('')).toEqual({
      battleDurationSeconds: null,
      enemiesDefeated: null,
      expAcquired: null,
      mesosAcquired: null,
    });
    expect(
      parseBattleAnalysisOcrText(
        ['Total Damage 9,999', 'Average Damage 1,234', 'Average EXP 567'].join('\n'),
      ),
    ).toEqual({
      battleDurationSeconds: null,
      enemiesDefeated: null,
      expAcquired: null,
      mesosAcquired: null,
    });
    expect(parseBattleAnalysisOcrText('EXP Acquired 123,456').expAcquired).toBe(123_456);
    expect(parseBattleAnalysisOcrText('Mesos Acquired').mesosAcquired).toBeNull();
  });
});

describe('OCR 用时转秒与数量清洗', () => {
  it('HH:MM:SS / MM:SS / 时分秒文案', () => {
    expect(parseDurationTextToSeconds('00:05:12')).toBe(312);
    expect(parseDurationTextToSeconds('05:12')).toBe(312);
    expect(parseDurationTextToSeconds('1h 2m 3s')).toBe(3723);
    expect(parseDurationTextToSeconds('3 min 25 sec')).toBe(205);
    expect(parseDurationTextToSeconds('1:99')).toBeNull();
    expect(parseDurationTextToSeconds('no duration')).toBeNull();
  });

  it('数量只保留纯整数（千分位逗号 / 点 / 空白均清洗）', () => {
    expect(parseQuantityOcrText('1,234')).toBe(1234);
    expect(parseQuantityOcrText('1.234')).toBe(1234);
    expect(parseQuantityOcrText('O,I00')).toBe(100);
    expect(parseQuantityOcrText(' 12 345 ')).toBe(12345);
    expect(parseQuantityOcrText('—')).toBeNull();
    expect(parseQuantityOcrText('')).toBeNull();
  });
});
