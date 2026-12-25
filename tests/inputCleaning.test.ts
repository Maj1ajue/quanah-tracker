import { describe, expect, it } from 'vitest';
import { normalizeCountInput, parseCountInput } from '../src/client/utils.ts';

describe('大整数数量输入清洗', () => {
  it('把复制自游戏的英文点号或逗号千分位转为纯数字', () => {
    expect(normalizeCountInput('36.506.800.060.708')).toBe('36506800060708');
    expect(normalizeCountInput('18,995,422')).toBe('18995422');
    expect(normalizeCountInput('1,234.567.890')).toBe('1234567890');
    expect(parseCountInput('36.506.800.060.708')).toBe(36506800060708);
    expect(parseCountInput('18,995,422')).toBe(18995422);
  });

  it('去掉首尾/中间空白与中文逗号，保留原本的纯数字输入', () => {
    expect(normalizeCountInput(' 12 345，678 ')).toBe('12345678');
    expect(normalizeCountInput('123')).toBe('123');
    expect(parseCountInput('123')).toBe(123);
    expect(parseCountInput('')).toBeNull();
  });

  it('不把点号当作小数的整数栏位只保留数字', () => {
    expect(normalizeCountInput('1.234')).toBe('1234');
    expect(parseCountInput('999,999,999,999,999')).toBe(999999999999999);
    expect(parseCountInput('999999999999999999999999')).toBeNull();
  });
});
