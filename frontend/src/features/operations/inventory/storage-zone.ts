import type {Zone} from '@/lib/demo';
/** Aliases already supported by the two existing adapters; unknown stays unknown. */
export function storageZone(value: string | null | undefined):Zone|null {
 switch(value?.trim().toLowerCase().replace(/\s+/g,' ')){
 case 'normal temperature':case 'dry':case 'dry storage':case 'ambient':case 'room temperature':return 'Dry';
 case 'chill':case 'chilled':case 'chiller':case 'refrigerated':case 'cold':return 'Chilled';
 case 'freezer':case 'frozen':case 'freeze':return 'Frozen';
 default:return null;
 }
}
export function inventoryReadError(cause:unknown):'permission'|'setup'|'load' {
 const error=cause as {code?:string;status?:number};
 return error?.code==='42501'||error?.status===401||error?.status===403?'permission':
 error?.code==='PGRST202'||error?.code==='PGRST205'?'setup':'load';
}
