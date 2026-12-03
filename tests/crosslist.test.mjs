import test from 'node:test';
import assert from 'node:assert/strict';
import {validateWorkspace} from '../worker/security.js';
import {proofStats} from '../worker/proof.js';

const base = () => ({items: [{id: '1', name: 'Jacket', cost: 5, status: 'In Stock', price: null, sale: null, refund: null}], sales: [], expenses: [], sources: [], research: []});

test('validateWorkspace accepts cross-listing fields and rejects bad links', () => {
  const ok = base();
  Object.assign(ok.items[0], {onDepop: true, depopUrl: 'https://www.depop.com/products/dom-jacket-123/', onEbay: true, ebayUrl: 'https://www.ebay.co.uk/itm/123456789012',
    seller: 'dom-vintage', delisted: 'Depop', ebayTitle: 'Vintage jacket', depopDescription: 'Lovely jacket #vintage', ebayDescription: 'Brand: X'});
  assert.ok(validateWorkspace(ok, 'owner'));
  const badDepop = base(); badDepop.items[0].depopUrl = 'https://evil.example/products/x';
  assert.throws(() => validateWorkspace(badDepop, 'owner'), /Depop product link/);
  const badEbay = base(); badEbay.items[0].ebayUrl = 'https://www.ebay.co.uk/sch/jacket';
  assert.throws(() => validateWorkspace(badEbay, 'owner'), /eBay item link/);
  const badFlag = base(); badFlag.items[0].onEbay = 'yes';
  assert.throws(() => validateWorkspace(badFlag, 'owner'), /Invalid listing details/);
  const longTitle = base(); longTitle.items[0].ebayTitle = 'x'.repeat(81);
  assert.throws(() => validateWorkspace(longTitle, 'owner'), /Invalid listing details/);
});

test('validateWorkspace accepts Vestiaire Collective links and accounts', () => {
  const ok = base(); Object.assign(ok.items[0], {onVestiaire: true, vestiaireUrl: 'https://uk.vestiairecollective.com/women-bags/handbags/chanel/black-leather-chanel-handbag-12345678.shtml'});
  ok.sellers = [{id: 'vc', platform: 'Vestiaire', name: 'dom_vc'}];
  assert.ok(validateWorkspace(ok, 'owner'));
  const bad = base(); bad.items[0].vestiaireUrl = 'https://vestiairecollective.com.evil.example/x-12345678.shtml';
  assert.throws(() => validateWorkspace(bad, 'owner'), /Vestiaire Collective item link/);
  const flag = base(); flag.items[0].onVestiaire = 1;
  assert.throws(() => validateWorkspace(flag, 'owner'), /Invalid listing details/);
});

test('validateWorkspace checks selling accounts', () => {
  const ok = base(); ok.sellers = [{id: 'main', platform: 'Vinted', name: 'dom_vintage', email: 'a@b.co'}, {id: 'two', platform: 'Depop', name: 'dom2'}];
  assert.ok(validateWorkspace(ok, 'owner'));
  const dup = base(); dup.sellers = [{id: 'a', platform: 'Vinted', name: 'x'}, {id: 'a', platform: 'eBay', name: 'y'}];
  assert.throws(() => validateWorkspace(dup, 'owner'));
  const plat = base(); plat.sellers = [{id: 'a', platform: 'Etsy', name: 'x'}];
  assert.throws(() => validateWorkspace(plat, 'owner'));
  const extra = base(); extra.sellers = [{id: 'a', platform: 'Vinted', name: 'x', password: 'no'}];
  assert.throws(() => validateWorkspace(extra, 'owner'));
  const many = base(); many.sellers = Array.from({length: 13}, (_, i) => ({id: 's' + i, platform: 'Vinted', name: 'n' + i}));
  assert.throws(() => validateWorkspace(many, 'owner'));
});

test('proofStats returns counts only', () => {
  const s = proofStats({items: [{id: '1', purchasedAt: '2025-09-02'}, {id: '2', purchasedAt: '2026-01-05'}, {id: '3', deletedAt: '2026-01-01'}],
    trades: [{itemId: '1', amount: 20, soldAt: '2026-12-01', emailId: 'e1', buyer: 'someone'}, {itemId: '2', amount: 30, soldAt: '2026-11-01'}]}, new Date('2026-12-03T10:00:00Z'));
  assert.deepEqual({...s, updatedAt: undefined}, {pieces: 2, sales: 2, fromEmail: 1, salesThisMonth: 1, since: '2025-09', updatedAt: undefined});
  assert.ok(!JSON.stringify(s).includes('someone') && !JSON.stringify(s).includes('20'.repeat(1) + ',"amount'));
});
