import test from "node:test";
import assert from "node:assert/strict";
import axios from "axios";

test("Ollama generation and health checks forward optional Bearer authentication",async()=>{
  const originalPost=axios.post;
  const originalGet=axios.get;
  const envKeys=["OLLAMA_URL","OLLAMA_MODEL","OLLAMA_API_KEY"];
  const previous=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
  const testKey="test-only-ollama-key";
  let request;
  let healthRequest;

  try{
    process.env.OLLAMA_URL="https://ollama.example/api/generate";
    process.env.OLLAMA_MODEL="test-model";
    process.env.OLLAMA_API_KEY=testKey;

    axios.post=async(url,body,config)=>{
      request={url,body,config};
      return {data:{response:'{"ok":true}'}};
    };
    axios.get=async(url,config)=>{
      healthRequest={url,config};
      return {data:{models:[]}};
    };

    const {askOllama}=await import("./OllamaClient.js?request-test");
    const healthModule=await import("../providers/health/AfriAIProviderHealth.js?request-test");

    const output=await askOllama("Generate JSON",{
      model:"coding-model",
      maxOutputTokens:8192,
      timeoutMs:180000,
      temperature:0.1,
      responseFormat:"json"
    });

    assert.equal(output,'{"ok":true}');
    assert.equal(request.url,"https://ollama.example/api/generate");
    assert.equal(request.body.model,"coding-model");
    assert.equal(request.body.options.num_predict,8192);
    assert.equal(request.body.format,"json");
    assert.equal(request.config.timeout,180000);
    assert.equal(request.config.headers.Authorization,`Bearer ${testKey}`);

    assert.equal(await healthModule.default.check({name:"ollama"}),true);
    assert.equal(healthRequest.url,"https://ollama.example/api/tags");
    assert.equal(healthRequest.config.timeout,2000);
    assert.equal(healthRequest.config.headers.Authorization,`Bearer ${testKey}`);
  }finally{
    axios.post=originalPost;
    axios.get=originalGet;
    for(const key of envKeys){
      if(previous[key]===undefined) delete process.env[key];
      else process.env[key]=previous[key];
    }
  }
});

test("Ollama sends a supplied JSON Schema as the native format",async()=>{
  const originalPost=axios.post;
  const envKeys=["OLLAMA_URL","OLLAMA_MODEL","OLLAMA_API_KEY"];
  const previous=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
  const schema={type:"object",additionalProperties:false,required:["ok"],properties:{ok:{type:"boolean"}}};
  let request;
  try{
    process.env.OLLAMA_URL="https://ollama.example/api/generate";
    process.env.OLLAMA_MODEL="test-model";
    delete process.env.OLLAMA_API_KEY;
    axios.post=async(url,body)=>{request={url,body};return {data:{response:JSON.stringify({ok:true})}};};
    const {askOllama}=await import("./OllamaClient.js?schema-format-test");
    assert.equal(await askOllama("Return JSON",{responseFormat:"json",responseSchema:schema}),JSON.stringify({ok:true}));
    assert.equal(request.body.format,schema);
  }finally{
    axios.post=originalPost;
    for(const key of envKeys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}
  }
});

test("Ollama Cloud uses the chat contract and preserves the configured model",async()=>{
  const originalPost=axios.post;
  const envKeys=["OLLAMA_URL","OLLAMA_MODEL","OLLAMA_API_KEY"];
  const previous=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
  let request;
  try{
    process.env.OLLAMA_URL="https://ollama.com/api/generate";
    process.env.OLLAMA_MODEL="nemotron-3-nano:30b";
    process.env.OLLAMA_API_KEY="test-cloud-key";
    axios.post=async(url,body,config)=>{
      request={url,body,config};
      return {data:{message:{content:"cloud response"}}};
    };
    const {askOllama}=await import("./OllamaClient.js?cloud-chat-test");
    assert.equal(await askOllama("Test cloud prompt"),"cloud response");
    assert.equal(request.url,"https://ollama.com/api/chat");
    assert.equal(request.body.model,"nemotron-3-nano:30b");
    assert.deepEqual(request.body.messages,[{role:"user",content:"Test cloud prompt"}]);
    assert.equal(request.body.stream,false);
    assert.equal(request.config.headers.Authorization,"Bearer test-cloud-key");
  }finally{
    axios.post=originalPost;
    for(const key of envKeys){
      if(previous[key]===undefined) delete process.env[key];
      else process.env[key]=previous[key];
    }
  }
});

test("Ollama errors log sanitized HTTP status without exposing secrets or response bodies",async()=>{
  const originalPost=axios.post;
  const originalLog=console.log;
  const envKeys=["OLLAMA_URL","OLLAMA_MODEL","OLLAMA_API_KEY"];
  const previous=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
  const testKey="private-test-api-key";
  const testUrl="https://ollama.example/api/generate";
  const logs=[];
  try{
    process.env.OLLAMA_URL=testUrl;
    process.env.OLLAMA_MODEL="test-model";
    process.env.OLLAMA_API_KEY=testKey;
    axios.post=async()=>{
      const error=new Error("private upstream response body");
      error.code="ERR_BAD_REQUEST";
      error.response={status:410,data:{error:'model unavailable {"refresh_token":"refresh-private-secret","refreshToken":"refresh-camel-secret","clientSecret":"client-camel-secret","Authorization":"Basic json-basic-secret"} at https://private.example/path api_key=private-test-api-key Bearer private-bearer-secret Authorization: Basic basic-private-secret apiKey=api-private-secret client_secret=client-private-secret'}};
      throw error;
    };
    console.log=(...args)=>logs.push(args.join(" "));
    const {askOllama}=await import("./OllamaClient.js?sanitized-error-test");
    assert.equal(await askOllama("test"),"");
    const output=logs.join(" ");
    assert.match(output,/HTTP_410/);
    assert.match(output,/CODE_ERR_BAD_REQUEST/);
    assert.match(output,/CLASS_RESOURCE_GONE/);
    assert.equal(output.includes(testKey),false);
    assert.equal(output.includes(testUrl),false);
    assert.equal(output.includes("private upstream"),false);
    assert.equal(output.includes("private-test-api-key"),false);
    assert.equal(output.includes("private-bearer-secret"),false);
    for(const secret of ["basic-private-secret","api-private-secret","client-private-secret","refresh-private-secret","refresh-camel-secret","client-camel-secret","json-basic-secret"]){
      assert.equal(output.includes(secret),false,`Leaked credential: ${secret}`);
    }
    assert.match(output,/authorization=\[REDACTED\]/i);
    assert.match(output,/apikey=\[REDACTED\]/i);
    assert.match(output,/client_secret=\[REDACTED\]/i);
    assert.match(output,/refresh_token=\[REDACTED\]/i);
    assert.match(output,/DETAIL_model unavailable/);
    assert.match(output,/\[URL\]/);
    assert.match(output,/api_key=\[REDACTED\]/);
    assert.match(output,/Bearer \[REDACTED\]/);
    const detail=output.split("DETAIL_")[1]||"";
    assert.ok(detail.length<=160);
  }finally{
    axios.post=originalPost;
    console.log=originalLog;
    for(const key of envKeys){
      if(previous[key]===undefined) delete process.env[key];
      else process.env[key]=previous[key];
    }
  }
});
