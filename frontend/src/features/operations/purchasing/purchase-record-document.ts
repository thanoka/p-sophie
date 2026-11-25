import type {TDocumentDefinitions} from 'pdfmake/interfaces';
import type {OrderRow,IngredientOption,SupplierRow} from '../production';
import type {Translate} from '@/lib/language';
export function purchaseRecord(order:OrderRow,ingredients:IngredientOption[],suppliers:SupplierRow[]){
 const ingredient=ingredients.find(i=>i.sku_id===order.sku_id);
 return {id:order.id,sku:order.sku_id,name:ingredient?.sku_name??order.sku_id,unit:ingredient?.unit??null,
 supplier:suppliers.find(s=>s.id===order.supplier_id)?.name??order.supplier_id,orderedOn:order.created_on,expectedOn:order.expected_on,
 ordered:order.ordered,received:order.received,outstanding:order.cancelled_at?0:order.ordered-order.received,
 unitCost:order.unit_cost,total:order.unit_cost===null?null:order.ordered*order.unit_cost,
 status:order.cancelled_at?'Cancelled':order.received===order.ordered?'Received':order.received>0?'Partially received':'Open'};
}
export type PurchaseRecord=ReturnType<typeof purchaseRecord>;
export function purchaseRecordPdfDefinition(record:PurchaseRecord,t:Translate):TDocumentDefinitions {
 const fields=[['Order',record.id],['Supplier',record.supplier],['Ingredient',record.name],['Order date',record.orderedOn],['Expected on',record.expectedOn??t('Unknown')],['Status',t(record.status)],
 ['Ordered quantity',record.ordered+' '+(record.unit??t('Unknown'))],['Received quantity',record.received+' '+(record.unit??t('Unknown'))],['Outstanding quantity',record.outstanding+' '+(record.unit??t('Unknown'))],
 ['Unit cost (USD)',record.unitCost===null?t('Unknown'):String(record.unitCost)],['Estimated cost',record.total===null?t('Unknown'):record.total.toFixed(2)+' USD']];
 return {info:{title:t('Purchase order record')+' '+record.id,author:'StockSophie'},pageSize:'A4',pageMargins:[40,40,40,40],
 defaultStyle:{font:'NotoSansThai',fontSize:11,color:'#332b18'},content:[
 {text:'StockSophie',fontSize:22,bold:true,color:'#8c6b1d'},{text:t('Purchase order record'),fontSize:16,margin:[0,8,0,8]},
 {text:t('Read-only copy of Supabase records. Not a tax invoice.'),fontSize:9,margin:[0,0,0,14]},
 {table:{widths:['auto','*'],body:fields.map(([label,value])=>[{text:t(label),bold:true},{text:value}])},layout:'lightHorizontalLines'}]};
}
