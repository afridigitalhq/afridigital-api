import axios from "axios";

const OLLAMA_URL=process.env.OLLAMA_URL||"";
const OLLAMA_MODEL=process.env.OLLAMA_MODEL||"qwen2:0.5b";
const OLLAMA_API_KEY=process.env.OLLAMA_API_KEY||"";
const DEFAULT_TIMEOUT_MS=Number(process.env.AFRIAI_PROVIDER_TIMEOUT_MS||60000);
const DEFAULT_NUM_PREDICT=Number(process.env.AFRIAI_OLLAMA_NUM_PREDICT||48);
const DEFAULT_TEMPERATURE=Number(process.env.AFRIAI_OLLAMA_TEMPERATURE||0.1);

function bounded(value,fallback,min,max){
  const number=Number(value);
  return Number.isFinite(number)?Math.min(max,Math.max(min,Math.floor(number))):fallback;
}

function endpoint(){
  return OLLAMA_URL||"http://127.0.0.1:11434/api/generate";
}

function isOllamaCloud(url){
  try{
    return new URL(url).hostname==="ollama.com";
  }catch{
    return false;
  }
}

function cloudChatEndpoint(url){
  const parsed=new URL(url);
  parsed.pathname="/api/chat";
  parsed.search="";
  parsed.hash="";
  return parsed.toString();
}

export function ollamaConfig(){
  return {
    url:endpoint(),
    model:OLLAMA_MODEL,
    configured:Boolean(OLLAMA_URL),
    mode:OLLAMA_URL?"REMOTE":"LOCAL"
  };
}

function failureClass(status){ if(status===410)return "RESOURCE_GONE"; if(status===404)return "NOT_FOUND"; if(status===401||status===403)return "AUTHORIZATION"; if(status===429)return "RATE_LIMITED"; if(status!==null&&status>=500)return "UPSTREAM_FAILURE"; return "REQUEST_FAILURE"; }

function sanitizedProviderError(error){
  const value=error?.response?.data?.error;
  if(typeof value!=="string") return "";
  return value
    .replace(/[\r\n\t]+/g," ")
    .replace(/Bearer\s+\S+/gi,"Bearer [REDACTED]")
    .replace(/\b(authorization|proxy-authorization)\s*:\s*(?:Basic|Bearer)\s+\S+/gi,"$1=[REDACTED]")
    .replace(/\b(authorization|proxy-authorization)\b["]?\s*[:=]\s*["]?(?:Basic|Bearer)\s+\S+/gi,"$1=[REDACTED]")
    .replace(/\b(api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|client[_-]?secret|token|secret|password)\b["]?\s*[:=]\s*["]?\S+/gi,"$1=[REDACTED]")
    .replace(/\b(api[_-]?key|access[_-]?token|token|secret|password)\s*[:=]\s*["']?[^,\s"']+/gi,"$1=[REDACTED]")
    .replace(/https?:\/\/[^\s"'<>]+/gi,"[URL]")
    .replace(/\s+/g," ")
    .trim()
    .slice(0,160);
}

export async function askOllama(prompt,options={}){
  if(typeof prompt!=="string"||!prompt.trim()) return "";

  const config=ollamaConfig();
  const model=typeof options.model==="string"&&options.model.trim()?options.model.trim():config.model;
  const numPredict=bounded(options.maxOutputTokens??options.numPredict,DEFAULT_NUM_PREDICT,1,16384);
  const timeout=bounded(options.timeoutMs,DEFAULT_TIMEOUT_MS,1000,300000);
  const temperature=Number.isFinite(Number(options.temperature))
    ?Math.min(2,Math.max(0,Number(options.temperature)))
    :DEFAULT_TEMPERATURE;

  try{
    const cloud=isOllamaCloud(config.url);
    const requestUrl=cloud?cloudChatEndpoint(config.url):config.url;
    const body=cloud
      ?{
          model,
          messages:[{role:"user",content:prompt}],
          stream:false,
          options:{num_predict:numPredict,temperature},
          ...(options.responseFormat==="json"?{format:options.responseSchema&&typeof options.responseSchema==="object" && !Array.isArray(options.responseSchema)?options.responseSchema:"json"}:{})
        }
      :{
          model,
          prompt,
          stream:false,
          options:{num_predict:numPredict,temperature},
          ...(options.responseFormat==="json"?{format:options.responseSchema&&typeof options.responseSchema==="object" && !Array.isArray(options.responseSchema)?options.responseSchema:"json"}:{})
        };
    const response=await axios.post(requestUrl,body,{
      timeout,
      headers:{
        ...(OLLAMA_API_KEY?{Authorization:`Bearer ${OLLAMA_API_KEY}`}:{ }),
        "Content-Type":"application/json"
      }
    });
    return (cloud?response.data?.message?.content:response.data?.response)||"";
  }catch(error){
    const status=Number.isInteger(error?.response?.status)?error.response.status:null;
    const code=typeof error?.code==="string"&&/^[A-Z0-9_-]{1,64}$/i.test(error.code)?error.code:null;
    const providerError=sanitizedProviderError(error);
    console.log("⚠️ Ollama unavailable:",status===null?"REQUEST_FAILED":`HTTP_${status}`,code?`CODE_${code}`:"",`CLASS_${failureClass(status)}`,providerError?`DETAIL_${providerError}`:"");
    return "";
  }
}

export default askOllama;
