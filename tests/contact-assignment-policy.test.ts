import {test} from 'node:test';
import assert from 'node:assert/strict';
import {configurationSchema,matchesRule} from '../src/modules/contacts/services/contact-assignment-policy';
const base={logic:'AND',conditions:[{field:'company',operator:'EQ',value:'Example'}],strategy:'MANUAL',teamId:null,agentIds:[],capacity:null,fallback:'KEEP_UNASSIGNED',startsAt:null,endsAt:null};
test('condition matching and missing fields',()=>{const c=configurationSchema.parse(base);assert.equal(matchesRule(c,{company:'example'}),true);assert.equal(matchesRule(c,{}),false);});
test('rejects missing team and invalid schedule',()=>{assert.equal(configurationSchema.safeParse({...base,strategy:'ROUND_ROBIN'}).success,false);assert.equal(configurationSchema.safeParse({...base,startsAt:'2027-01-01T00:00:00Z',endsAt:'2026-01-01T00:00:00Z'}).success,false);});
