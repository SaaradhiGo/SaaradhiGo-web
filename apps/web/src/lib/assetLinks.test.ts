import { describe, expect, it } from 'vitest';
import { assetLinks, fingerprints } from './assetLinks';

const A = Array.from({ length: 32 }, () => 'AB').join(':');
const B = Array.from({ length: 32 }, () => '0c').join(':');

describe('assetlinks.json (round 17)', () => {
  it('keeps only well-formed SHA-256 fingerprints, upper-cased', () => {
    expect(fingerprints(` ${A} , ${B}, nope, 78:B7`)).toEqual([A, B.toUpperCase()]);
    expect(fingerprints(undefined)).toEqual([]);
  });

  it('lists each app that has fingerprints and nothing else', () => {
    const links = assetLinks({ ANDROID_ASSETLINKS_RIDER_SHA256: A });
    expect(links).toEqual([{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: 'com.saaradhigo.rider', sha256_cert_fingerprints: [A] },
    }]);
    expect(assetLinks({})).toEqual([]);
  });
});
