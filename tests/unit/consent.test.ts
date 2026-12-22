import { describe, expect, it } from 'vitest';
import { useConsent } from '@/stores/consent';

const MODEL = 'HuggingFaceTB/SmolLM2-360M-Instruct';

describe('model consent store', () => {
  it('starts without consent', () => {
    expect(useConsent.getState().hasConsent(MODEL)).toBe(false);
  });

  it('records consent with a timestamp', () => {
    useConsent.getState().accept(MODEL);
    const record = useConsent.getState().records[MODEL];
    expect(record?.modelId).toBe(MODEL);
    expect(record?.acceptedAt).toBeGreaterThan(0);
    expect(useConsent.getState().hasConsent(MODEL)).toBe(true);
  });

  it('scopes consent to the accepted model only', () => {
    useConsent.getState().accept(MODEL);
    expect(useConsent.getState().hasConsent('other/model')).toBe(false);
  });

  it('revokes consent for one model without touching others', () => {
    useConsent.getState().accept(MODEL);
    useConsent.getState().accept('other/model');
    useConsent.getState().revoke(MODEL);
    expect(useConsent.getState().hasConsent(MODEL)).toBe(false);
    expect(useConsent.getState().hasConsent('other/model')).toBe(true);
  });

  it('treats an older terms version as no consent', () => {
    useConsent.setState({ records: { [MODEL]: { modelId: MODEL, termsVersion: 0, acceptedAt: 1 } } });
    expect(useConsent.getState().hasConsent(MODEL)).toBe(false);
  });
});
