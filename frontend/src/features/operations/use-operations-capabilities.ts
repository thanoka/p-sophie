"use client";
import {useEffect,useState} from 'react';
import {blockedOperations,type OperationsCapabilities} from './operations-capabilities';
export function useOperationsCapabilities(generation=0) {
 const [result,setResult]=useState<OperationsCapabilities>(blockedOperations);
 useEffect(()=>{const controller=new AbortController();setResult(blockedOperations);
 fetch('/api/operations/capabilities/',{cache:'no-store',signal:controller.signal}).then(async response=>{
  const value=await response.json();
  if(!controller.signal.aborted) setResult({...blockedOperations,...value,verified:response.ok && value.verified===true,canWrite:response.ok && value.verified===true && value.canWrite===true && value.role==='operator',canDeleteSupplier:false});
 }).catch(()=>{if(!controller.signal.aborted)setResult(blockedOperations);});return()=>controller.abort();},[generation]);
 return result;
}
