import test from "node:test";
import assert from "node:assert/strict";
import {createAfriRuncrateAdapter} from "./AfriRuncrateAdapter.js";

const API_URL="https://api.runcrate.ai/v1/chat/completions";
const TEST_KEY="runcrate-test-key-never-real";

function setup({env={},post}={}){
  const requests=[];
  const client={post:async(url,body,config)=>{
    requests.push({url,body,config});
    return post?post(url,body,config):{data:{choices:[{message:{content:"generated output"}}],usage:{total_tokens:12}}};
  }};
  return {adapter:createAfriRuncrateAdapter({httpClient:client,env:{RUNCRATE_API_KEY:TEST_KEY,...env}}),requests};
}

test("Runcrate sends an authenticated OpenAI-compatible chat request",async()=>{
  const {adapter,requests}=setup();
  const result=await adapter.generate({prompt:"Write a safe test",model:"test-model",maxOutputTokens:700,timeoutMs:12345,temperature:0.2});
  const r=requests[0];
  assert.equal(r.url,API_URL);
  assert.equal(r.config.headers.Authorization,`Bearer ${TEST_KEY}`);
  assert.equal(r.config.timeout,12345);
  assert.equal(r.body.model,"test-model");
  assert.deepEqual(r.body.messages,[{role:"user",content:"Write a safe test"}]);
  assert.equal(r.body.stream,false);
  assert.equal(r.body.max_tokens,700);
  assert.equal(r.body.temperature,0.2);
  assert.equal(result.provider,"runcrate");
  assert.equal(result.content,"generated output");
  assert.deepEqual(result.usage,{total_tokens:12});
});

test("Runcrate uses configured model and JSON object mode",async()=>{
  const {adapter,requests}=setup({env:{AFRIDIGITAL_RUNCRATE_MODEL:"configured-model"}});
  await adapter.generate({prompt:"Return JSON",responseFormat:"json"});
  assert.equal(requests[0].body.model,"configured-model");
  assert.deepEqual(requests[0].body.response_format,{type:"json_object"});
});

test("Runcrate omits JSON mode for text requests",async()=>{
  const {adapter,requests}=setup();
  await adapter.generate({prompt:"Return text",responseFormat:"text"});
  assert.equal(Object.hasOwn(requests[0].body,"response_format"),false);
});

test("Runcrate rejects missing API key without making a request",async()=>{
  const {adapter,requests}=setup({env:{RUNCRATE_API_KEY:"  "}});
  await assert.rejects(adapter.generate({prompt:"test"}),/AFRI_RUNCRATE_API_KEY_MISSING/);
  assert.equal(requests.length,0);
});

test("Runcrate classifies missing choices safely",async()=>{
  const {adapter}=setup({post:async()=>({data:{choices:[]}})});
  await assert.rejects(adapter.generate({prompt:"test"}),e=>e.message==="AFRI_RUNCRATE_NO_CHOICES");
});

test("Runcrate classifies a missing message safely",async()=>{
  const {adapter}=setup({post:async()=>({data:{choices:[{}]}})});
  await assert.rejects(adapter.generate({prompt:"test"}),e=>e.message==="AFRI_RUNCRATE_MISSING_MESSAGE");
});

test("Runcrate classifies missing content safely",async()=>{
  const {adapter}=setup({post:async()=>({data:{choices:[{message:{role:"assistant"}}]}})});
  await assert.rejects(adapter.generate({prompt:"test"}),e=>e.message==="AFRI_RUNCRATE_MISSING_CONTENT");
});

test("Runcrate rejects non-string content safely",async()=>{
  const {adapter}=setup({post:async()=>({data:{choices:[{message:{content:{text:"private"}}}]}})});
  await assert.rejects(adapter.generate({prompt:"test"}),e=>e.message==="AFRI_RUNCRATE_INVALID_CONTENT");
});

test("Runcrate classifies empty content safely",async()=>{
  const {adapter}=setup({post:async()=>({data:{choices:[{message:{content:"  "}}]}})});
  await assert.rejects(adapter.generate({prompt:"test"}),e=>e.message==="AFRI_RUNCRATE_EMPTY_CONTENT");
});

test("Runcrate identifies completions that finish without text",async()=>{
  const {adapter}=setup({post:async()=>({data:{choices:[{message:{content:""},finish_reason:"length"}]}})});
  await assert.rejects(adapter.generate({prompt:"test"}),e=>e.message==="AFRI_RUNCRATE_FINISHED_WITHOUT_TEXT");
});

test("Runcrate maps upstream HTTP errors to sanitized stable codes",async(t)=>{
  for(const [status,expected] of [[401,"AFRI_RUNCRATE_AUTH_FAILED"],[413,"AFRI_RUNCRATE_PROMPT_TOO_LARGE"],[429,"AFRI_RUNCRATE_RATE_LIMITED"],[529,"AFRI_RUNCRATE_OVERLOADED"],[503,"AFRI_RUNCRATE_UPSTREAM_ERROR"],[400,"AFRI_RUNCRATE_REQUEST_FAILED"]]){
    await t.test(String(status),async()=>{
      const {adapter}=setup({post:async()=>{const e=new Error("private response");e.response={status,data:{error:"private details"}};throw e;}});
      await assert.rejects(adapter.generate({prompt:"test"}),e=>e.message===expected);
    });
  }
});

test("Runcrate maps timeouts without exposing underlying error details",async()=>{
  const {adapter}=setup({post:async()=>{const e=new Error("private timeout detail");e.code="ECONNABORTED";throw e;}});
  await assert.rejects(adapter.generate({prompt:"test"}),/AFRI_RUNCRATE_TIMEOUT/);
});

test("Runcrate health remains UNKNOWN without a network request",async()=>{
  const {adapter,requests}=setup();
  assert.deepEqual(await adapter.health(),{status:"UNKNOWN",provider:"runcrate"});
  assert.equal(requests.length,0);
});
