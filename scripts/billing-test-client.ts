import 'dotenv/config';
import http from 'node:http';
import assert from 'node:assert/strict';
export class BillingTestClient {
 private token = process.env.PLATFORM_TEST_TOKEN || '';
 private ownSession = false;
 async request(path: string, body: Record<string, unknown>, expected = 200): Promise<any> {
  const payload = JSON.stringify(body);
  const result = await new Promise<{status:number; body:string}>((resolve,reject)=>{
   const req = http.request('http://127.0.0.1:4000/api/v1/platform'+path,{method:'POST',headers:{Host:process.env.PLATFORM_HOST || '157.173.108.167',Authorization:`Bearer ${this.token}`,'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}},res=>{
    let data=''; res.setEncoding('utf8'); res.on('data',c=>data+=c); res.on('error',reject); res.on('end',()=>resolve({status:res.statusCode||0,body:data}));
   }); req.on('error',reject); req.setTimeout(15000,()=>req.destroy(new Error('API timeout'))); req.end(payload);
  });
  assert.equal(result.status,expected,`${path}: ${result.body}`);
  const json=JSON.parse(result.body); assert.equal(json.success,expected<400); return json.data;
 }
 async login(){if(this.token)return; const email=process.env.PLATFORM_TEST_EMAIL,password=process.env.PLATFORM_TEST_PASSWORD; assert.ok(email&&password,'Set PLATFORM_TEST_EMAIL and PLATFORM_TEST_PASSWORD or PLATFORM_TEST_TOKEN'); const data=await this.request('/auth/login',{email,password}); assert.ok(data.accessToken); this.token=data.accessToken; this.ownSession=true;}
 async logout(){if(this.ownSession)await this.request('/auth/logout',{});}
}
