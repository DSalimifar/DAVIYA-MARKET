import {describe,it,expect} from 'vitest';
import {assertBalanced,saleJournal} from './journal';
describe('double entry',()=>{it('creates a balanced sale',()=>expect(()=>assertBalanced(saleJournal(1000n))).not.toThrow());it('rejects imbalance',()=>expect(()=>assertBalanced([{accountCode:'1',debit:5n,credit:0n},{accountCode:'2',debit:0n,credit:4n}])).toThrow());});
