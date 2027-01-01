import { checkoutEnabled, paymentEventsConfigured } from "../sitting-checkout/readiness.ts";
export type CancellationRule = { refund_basis_points:number; refund_application_fee:boolean };
export type CancellationPolicy = { version:string; owner:Record<string,CancellationRule>; sitter:Record<string,CancellationRule> };
const bands = new Set(["over_7_days","7_days_to_48h","under_48h"]);
const isObject = (v:unknown):v is Record<string,unknown> => !!v && typeof v==="object"&&!Array.isArray(v);
/** Toute valeur vient d'une configuration serveur explicite ; aucun barème activé par défaut. */
export function parseCancellationPolicy(raw:string|undefined):CancellationPolicy|null {
 if(!raw||raw.length>8192)return null;
 try{
  const p:unknown=JSON.parse(raw);
  if(!isObject(p)||Object.keys(p).length!==3||typeof p.version!=="string"||!(/^[A-Za-z0-9_.-]{1,80}$/).test(p.version))return null;
  const policy:CancellationPolicy={version:p.version,owner:{},sitter:{}};
  for(const role of ["owner","sitter"] as const){
   const rules=p[role];if(!isObject(rules))return null;
   for(const [band,r] of Object.entries(rules)){
    if(!bands.has(band)||!isObject(r)||Object.keys(r).length!==2||typeof r.refund_basis_points!=="number"||
      !Number.isInteger(r.refund_basis_points)||r.refund_basis_points<0||r.refund_basis_points>10000||
      typeof r.refund_application_fee!=="boolean"||(r.refund_basis_points===0&&r.refund_application_fee))return null;
    policy[role][band]={refund_basis_points:r.refund_basis_points,refund_application_fee:r.refund_application_fee};
   }
  }
  return Object.keys(policy.owner).length+Object.keys(policy.sitter).length>0?policy:null;
 }catch{return null;}
}
export function cancellationSandboxReadiness(input:{requested:string|undefined;project:string;key:string;recipe:string|undefined;policy:string|undefined;execution:string|undefined;postEvents:string|undefined;postSecret:string;checkoutEvents:string|undefined;checkoutSecret:string}){
 const policy=parseCancellationPolicy(input.policy);
 const enabled=checkoutEnabled(input.requested,input.project,input.key,input.recipe)&&policy!==null;
 // Les destinations Connect doivent être configurées séparément. Ceci contrôle
 // seulement la configuration, pas la réception effective des événements hébergés.
 const executionEnabled=enabled&&input.execution==="true"&&
  paymentEventsConfigured(input.checkoutEvents,input.checkoutSecret)&&
  paymentEventsConfigured(input.postEvents,input.postSecret)&&input.postSecret!==input.checkoutSecret;
 return {enabled,executionEnabled,policy};
}
