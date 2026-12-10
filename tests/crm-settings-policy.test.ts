import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crmSettingsInput, permitsOwnership } from '../src/modules/contacts/services/crm-settings-policy';
test('team policy is configurable',()=>{
 assert.equal(permitsOwnership(null,'owner',null),true);
 assert.equal(permitsOwnership({requireTeamForOwner:true},'owner',null),false);
 assert.equal(permitsOwnership({requireTeamForOwner:false},'owner',null),true);
 assert.equal(permitsOwnership({requireTeamForOwner:true},'owner','team'),true);
 assert.equal(permitsOwnership({requireTeamForOwner:true},null,null),true);
});
test('settings validation rejects invalid values and tenant injection',()=>{
 const valid={requireTeamForOwner:true,ownershipHistoryPageSize:25,expectedRevision:null};
 assert.equal(crmSettingsInput.safeParse(valid).success,true);
 for(const value of [0,101,1.5])assert.equal(crmSettingsInput.safeParse({...valid,ownershipHistoryPageSize:value}).success,false);
 assert.equal(crmSettingsInput.safeParse({...valid,organizationId:'other'}).success,false);
});
