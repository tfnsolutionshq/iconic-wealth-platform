import { describe, expect, it } from 'vitest';
import { NG_STATE_OPTIONS } from './index';

describe('NG_STATE_OPTIONS', () => {
  it('sends FCT, the value the API accepts, and shows FCT (Abuja)', () => {
    expect(NG_STATE_OPTIONS).toHaveLength(37);
    expect(NG_STATE_OPTIONS).toContainEqual({ value: 'FCT', label: 'FCT (Abuja)' });
    expect(NG_STATE_OPTIONS).toContainEqual({ value: 'Lagos', label: 'Lagos' });
  });
});
