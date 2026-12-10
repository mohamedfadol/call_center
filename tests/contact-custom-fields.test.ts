import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateCustomValue } from '../src/modules/contacts/services/contact-custom-field-validation';
const field={label:'Demo',required:true,kind:'NUMBER',options:[]};
test('zero is valid and strings are not numbers',()=>{assert.equal(validateCustomValue(field,0),0);assert.throws(()=>validateCustomValue(field,'0'));});
test('false is valid and required null is rejected',()=>{assert.equal(validateCustomValue({...field,kind:'BOOLEAN'},false),false);assert.throws(()=>validateCustomValue(field,null));});
test('invalid calendar dates and options rejected',()=>{assert.throws(()=>validateCustomValue({...field,kind:'DATE'},'2026-02-30'));assert.throws(()=>validateCustomValue({...field,kind:'SELECT',options:['VIP']},'Other'));});
