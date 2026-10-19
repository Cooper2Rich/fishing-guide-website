import { INITIAL_PRICES } from '../src/domain/quotes.ts';
export function phoneFields(patch:Record<string,string>={}):Record<string,string>{return {
 operation:crypto.randomUUID(),priceVersion:INITIAL_PRICES.id,readinessVersion:'unconfigured',kind:'fishing',
 name:'Synthetic phone customer',email:'phone@example.invalid',phone:'903-555-0100',notes:'Discussed by phone',date:'2026-10-25',
 species:'bass',lake:'cedar-creek',duration:'half-day',partySize:'4',equipment:'provided',equipmentNotes:'',...patch,
};}
