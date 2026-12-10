import { test } from 'node:test';import assert from 'node:assert/strict';import { engineSettingsInput } from '../src/modules/contacts/services/assignment-engine-settings-policy';
const valid={enabled:false,actorId:'123e4567-e89b-42d3-a456-426614174000',maxAttempts:5,retrySeconds:60,initialDelaySeconds:30,expectedRevision:null};
test('explicit settings required',()=>{assert.equal(engineSettingsInput.safeParse(valid).success,true);assert.equal(engineSettingsInput.safeParse({}).success,false);});
test('reject unsafe retry and extra fields',()=>{for(const value of [{...valid,maxAttempts:0},{...valid,retrySeconds:0},{...valid,organizationId:'other'}])assert.equal(engineSettingsInput.safeParse(value).success,false);});
