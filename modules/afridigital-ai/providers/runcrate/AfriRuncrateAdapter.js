import axios from "axios";
import {createAfriLLMProviderContract} from "../../contracts/AfriLLMProviderContract.js";

const API_URL="https://api.runcrate.ai/v1/chat/completions";
const DEFAULT_MODEL="deepseek-ai/DeepSeek-V4.1-Flash";

function getErrorCode(error){
  const status=Number(error?.response?.status)||0;
  if(status===401||status===403) return "AFRI_RUNCRATE_AUTH_FAILED";
  if(status===413) return "AFRI_RUNCRATE_PROMPT_TOO_LARGE";
  if(status===429) return "AFRI_RUNCRATE_RATE_LIMITED";
  if(status===529) return "AFRI_RUNCRATE_OVERLOADED";
  if(status>=500) return "AFRI_RUNCRATE_UPSTREAM_ERROR";
  if(error?.code==="ECONNABORTED"||error?.code==="ETIMEDOUT") return "AFRI_RUNCRATE_TIMEOUT";
  return "AFRI_RUNCRATE_REQUEST_FAILED";
}

export function createAfriRuncrateAdapter({httpClient=axios,env=process.env}={}){
  if(!httpClient||typeof httpClient.post!=="function") throw new Error("AFRI_RUNCRATE_ADAPTER_CLIENT_INVALID");
  return createAfriLLMProviderContract({
    name:"runcrate",
    capabilities:["generate"],
    generate:async(request={})=>{
      const apiKey=typeof env.RUNCRATE_API_KEY==="string"?env.RUNCRATE_API_KEY.trim():"";
      if(!apiKey) throw new Error("AFRI_RUNCRATE_API_KEY_MISSING");
      const model=request.model||env.AFRIDIGITAL_RUNCRATE_MODEL||DEFAULT_MODEL;
      const body={
        model,
        messages:[{role:"user",content:request.prompt}],
        stream:false,
        max_tokens:request.maxOutputTokens,
        temperature:request.temperature
      };
      if(request.responseFormat==="json") body.response_format={type:"json_object"};
      let response;
      try{
        response=await httpClient.post(API_URL,body,{
          timeout:request.timeoutMs,
          headers:{Authorization:`Bearer ${apiKey}`,"Content-Type":"application/json"}
        });
      }catch(error){
        throw new Error(getErrorCode(error));
      }
      const choices=response?.data?.choices;
      if(!Array.isArray(choices)||choices.length===0) {
        throw new Error("AFRI_RUNCRATE_NO_CHOICES");
      }
      const choice=choices[0];
      const message=choice?.message;
      if(!message||typeof message!=="object"||Array.isArray(message)) {
        throw new Error("AFRI_RUNCRATE_MISSING_MESSAGE");
      }
      if(!Object.prototype.hasOwnProperty.call(message,"content")) {
        throw new Error("AFRI_RUNCRATE_MISSING_CONTENT");
      }
      const content=message.content;
      if(typeof content!=="string") {
        throw new Error("AFRI_RUNCRATE_INVALID_CONTENT");
      }
      if(!content.trim()) {
        if(typeof choice.finish_reason==="string"&&choice.finish_reason.trim()) {
          throw new Error("AFRI_RUNCRATE_FINISHED_WITHOUT_TEXT");
        }
        throw new Error("AFRI_RUNCRATE_EMPTY_CONTENT");
      }
      return {provider:"runcrate",model,content,usage:response?.data?.usage||null};
    }
  });
}
export default createAfriRuncrateAdapter;
