import React,{useEffect,useMemo,useRef,useState} from 'react'
import { api } from '../lib/api'
import { dateText,money } from '../lib/format'
import { convertBetween,dealValue } from '../lib/currency'
import { useViewCurrency } from '../lib/useViewCurrency'
import { CurrencyPicker } from '../components/CurrencyPicker'
import { Button,Empty,ErrorBanner,Field,Input,Modal,Pagination,Pill,SectionHeader,Select,Textarea,statusTone } from '../components/UI'
import { Icon } from '../components/Icons'
import { navigate } from '../lib/router'
import { useAuth } from '../components/Auth'

const stages=['New Opportunity','Qualified','Discussion','Presales / Solutioning','Proposal Submitted','Awaiting Response','Negotiation']
// Editing an opportunity from the board is restricted to these logins, by request. This drawer is
// the only place in the app that edits an opportunity, so the restriction is effectively app-wide:
// every other login can read the board and open a deal, but not change one. It is a UI restriction,
// not a permission — the API still answers to whatever the caller's role allows, so anyone holding
// OPPORTUNITY_EDIT could still edit by calling it directly. Enforce it server-side if that matters.
// Both of Chandrika's logins: the seeded local one and the JSAN address production uses. Listing
// both means the same build works in either environment rather than silently hiding the control
// wherever the other address happens to be the real one.
const PIPELINE_EDIT_EMAILS=['chandrika@jsan.local','chandrikabr@jsanconsulting.com']
export default function PipelinePage({route,onToast}){
 const {user}=useAuth()
 const editAllowedHere=PIPELINE_EDIT_EMAILS.includes((user?.email||'').trim().toLowerCase())
 // Opened from a dashboard tile, the board should land on what was clicked rather than on
 // everything. Read once, from the hash that opened the page: `?status=Closed%20Won&mode=list`.
 const q0=route?.query
 const [mode,setMode]=useState(q0?.get('mode')==='list'?'list':'board')
 const [filters,setFilters]=useState({q:'',status:q0?.get('status')||'',forecast_category:q0?.get('forecast_category')||'',region:q0?.get('region')||'',page:1}); const [data,setData]=useState(null); const fx=useViewCurrency(data?.currency); const [error,setError]=useState(null); const [detail,setDetail]=useState(null); const [edit,setEdit]=useState(false); const [form,setForm]=useState({}); const [saved,setSaved]=useState([]); const [saveOpen,setSaveOpen]=useState(false); const [viewName,setViewName]=useState('')
 const qs=useMemo(()=>{const p=new URLSearchParams({page:String(filters.page),page_size:mode==='board'?'100':'20'});Object.entries(filters).forEach(([k,v])=>k!=='page'&&v&&p.set(k,v));return p.toString()},[filters,mode])
 // Each filter change fires its own request, and they can come back out of order: changing the
 // stage twice quickly left the board showing the FIRST filter's deals under the second filter's
 // name, which reads as the filter being broken. Only the newest request is allowed to paint.
 const reqRef=useRef(0)
 const load=async()=>{setError(null);const token=++reqRef.current;try{const [d,v]=await Promise.all([api.get('/api/query/opportunities?'+qs),api.get('/api/saved-views?module=opportunities')]);if(token!==reqRef.current)return;setData(d);setSaved(v);const requested=route?.query?.get('opp');if(requested&&!detail){const o=await api.get('/api/opportunities/'+requested);if(token===reqRef.current)setDetail(o)}}catch(e){if(token===reqRef.current)setError(e)}}
 useEffect(()=>{load()},[qs])
 const openOpp=async o=>{try{setDetail(await api.get(`/api/opportunities/${o.id}`));setForm({})}catch(e){onToast?.({type:'error',message:e.message})}}
 const saveView=async()=>{await api.post('/api/saved-views',{module:'opportunities',name:viewName,filters:{q:filters.q,status:filters.status,forecast_category:filters.forecast_category}});setSaveOpen(false);setViewName('');load();onToast?.({message:'Opportunity view saved'})}
 const applyView=v=>{let f={};try{f=JSON.parse(v.filters_json||'{}')}catch{};setFilters(x=>({...x,...f,page:1}))}
 const update=async e=>{e.preventDefault();try{await api.put(`/api/opportunities/${detail.opportunity.id}`,form);onToast?.({message:'Opportunity updated'});setEdit(false);setDetail(await api.get(`/api/opportunities/${detail.opportunity.id}`));load()}catch(err){onToast?.({type:'error',message:err.message})}}
 const addFollowup=async e=>{e.preventDefault();try{await api.post(`/api/opportunities/${detail.opportunity.id}/followups`,form);onToast?.({message:'Follow-up added'});setForm({});setDetail(await api.get(`/api/opportunities/${detail.opportunity.id}`));load()}catch(err){onToast?.({type:'error',message:err.message})}}
 const rows=data?.items||[]; const corporate=data?.currency||'USD'; const currency=fx.view; const cv=fx.convert
 // Column totals come from the server's per-stage roll-up over the whole filtered set, converted
 // once; adding raw native amounts from the current page used to label INR + USD as one USD figure.
 const stageTotal=stage=>{const g=data?.summary?.by_status?.[stage]; return g?{value:cv(g.value),unrated:g.unrated||0}:{value:0,unrated:0}}
 // The board is grouped by region. Region lives on the prospect, so the server resolves it and
 // rolls the stage totals up per region over the WHOLE filtered set — the same reason the flat
 // column headers are server-side. Summing the cards on screen would quietly under-report any
 // region whose deals did not all land on this page.
 const byRegion=data?.summary?.by_region||{}
 const regionTotal=(rg,stage)=>{const g=byRegion[rg]?.[stage]; return g?{value:cv(g.value),unrated:g.unrated||0,count:g.count}:{value:0,unrated:0,count:0}}
 // Only regions that actually hold a deal in the current filter, so the board does not open with a
 // screenful of empty regions. One region selected narrows it to that one.
 const boardRegions=Object.keys(byRegion).sort((a,b)=>a==='Unassigned'?1:b==='Unassigned'?-1:a.localeCompare(b))
 const regionOf=o=>(String(o.region||'').trim())||'Unassigned'
 // A region shows only the stages it actually holds deals in. Seven columns per region, most of
 // them reading "No deals", buried the two that mattered under a screen of nothing. The stages a
 // region has nothing in are still named underneath, so "we have no Negotiation in Europe" is
 // still answerable — it just does not cost a column to say it.
 const regionStages=rg=>stages.filter(st=>regionTotal(rg,st).count>0)
 const emptyStages=rg=>stages.filter(st=>regionTotal(rg,st).count===0)
 // A stage band is exactly as wide as the cards it holds, up to two card columns; past that the
 // cards wrap. Sized here rather than in CSS because only the count decides it, and the two CSS
 // ways of expressing "hug your children" either stretched the cards into banners or collapsed the
 // row to one card. 246px card, 7px gap, 8px padding each side, 1px border each side, and 2px of
 // tolerance — one pixel short and the second card wraps, which is how this first went wrong.
 const CARD=246, GAP=7, PAD=16+2+2
 const bandWidth=n=>{const k=Math.max(1,Math.min(n,2)); return `min(100%, ${k*CARD+(k-1)*GAP+PAD}px)`}
 // A region is as wide as its widest band, so a region holding single-card stages does not reserve
 // the same width as one holding pairs. Equal columns left Europe's 266px of cards sitting in a
 // 588px column, which reads as a gap between the regions rather than as a column that is simply
 // narrow. The "nothing in" line wraps inside this width instead of setting it.
 const regionWidth=rg=>{
  const counts=regionStages(rg).map(st=>rows.filter(x=>x.status===st&&regionOf(x)===rg).length)
  const k=Math.max(1,Math.min(Math.max(0,...counts),2))
  return `${k*CARD+(k-1)*GAP+PAD}px`
 }
 // A record carries the amount in the currency it was booked in, while the totals above it arrive
 // already converted. Rendering the record raw is what put a 100,000 INR card under a GBP column
 // header. Every amount on this page goes through here, so a card is always in the same currency
 // as the figures around it. A deal whose own currency has no rate keeps its real amount and says
 // so - it is the one case where a converted-looking number would be a lie.
 // What this user may actually change, straight from the record. Without it the drawer offered
 // every field to everyone and only discovered the truth on submit — a Presales Lead typing a new
 // amount got "Field edit permission denied: amount" after the fact, which reads as a broken app
 // rather than as a permission they do not hold.
 const perms=detail?.permissions||{}; const canClose=perms.can_close!==false
 // Both have to hold: the role may edit this record, and this login is one the board offers editing
 // to. They fail for different reasons, so the drawer says which rather than going silently inert.
 const roleCanEdit=perms.can_edit!==false; const canEdit=roleCanEdit&&editAllowedHere
 const readonly=new Set(perms.readonly_fields||[])
 const lockedNote=f=>readonly.has(f)?`Your role can see ${f.replace(/_/g,' ')} but not change it`:undefined
 // Closed stages are a closing decision, so they are only offered to someone who may close. The
 // current stage always stays in the list, or saving any other edit would silently move the deal.
 const stageOptions=cur=>[...new Set([...stages,...(canClose?['Closed Won','Closed Lost','Closed Hold']:[]),...(cur?[cur]:[])])]
 // The stage the form is on, which for an untouched form is the stage the deal is already at.
 // Reading form.status alone meant the outcome fields only appeared when someone CHANGED the
 // dropdown — and re-picking the same value fires no change event, so a deal already Closed Won
 // offered no way to correct its final amount. That is how a mistyped figure became unfixable here.
 const drawerStatus=form.status??detail?.opportunity?.status
 // The record's own panel leads with the figure that was actually entered. dealAmount re-expresses
 // a deal in the "View in" currency, which is right for the board and mandatory for its totals --
 // you cannot add AED to GBP -- but in the drawer it silently contradicted the "Amount (AED)" field
 // in the edit form directly below it: a deal booked at AED 1,000 read "Rs 24.3K" with nothing on
 // screen saying it had been converted, or from what. The native amount leads; the converted one
 // follows as an explicit approximation, and only when the view is actually a different currency.
 const drawerValue=o=>{
  const native=money(dealValue(o),o.currency)
  const code=c=>String(c||'').trim().toUpperCase()
  if(code(o.currency)===code(currency)) return native
  const converted=convertBetween(dealValue(o),o.currency,currency,corporate,fx.rates)
  return <>{native}<small className="converted-note">{converted==null?`no ${currency} rate`:`≈ ${money(converted,currency)}`}</small></>
 }
 const dealAmount=o=>{
  // dealValue, not o.amount: a won deal is worth what it closed at, which is what every total on
  // the dashboard and in the stage headers already counts it as.
  const converted=convertBetween(dealValue(o),o.currency,currency,corporate,fx.rates)
  return converted==null
   ? <>{money(dealValue(o),o.currency)}<small className="unrated-mark"> no {currency} rate</small></>
   : money(converted,currency)
 }
 return <><SectionHeader eyebrow="Commercial governance" title="Opportunity Pipeline" text="See the next stage, next commitment and forecast confidence for every pursuit." actions={<><CurrencyPicker fx={fx}/><Select value="" onChange={e=>{const v=saved.find(x=>String(x.id)===e.target.value);if(v)applyView(v)}}><option value="">Saved views ({saved.length})</option>{saved.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</Select><Button variant="soft" icon="filter" onClick={()=>setSaveOpen(true)}>Save view</Button><div className="view-toggle"><button className={mode==='board'?'active':''} onClick={()=>setMode('board')}>Board</button><button className={mode==='list'?'active':''} onClick={()=>setMode('list')}>List</button></div></>}/><div className="mini-kpis"><div><span>Open pipeline</span><strong>{money(cv(data?.summary?.pipeline),currency)}</strong></div><div><span>Best Case</span><strong>{money(cv(data?.summary?.best_case),currency)}</strong></div><div><span>Commit</span><strong>{money(cv(data?.summary?.commit),currency)}</strong></div><div><span>Follow-ups due</span><strong className="text-warning">{data?.summary?.followups_due??'—'}</strong></div></div><div className="toolbar-card"><div className="search-input"><Icon name="search"/><Input placeholder="Search company, opportunity or owner" value={filters.q} onChange={e=>setFilters(f=>({...f,q:e.target.value,page:1}))}/></div><Select value={filters.status} onChange={e=>setFilters(f=>({...f,status:e.target.value,page:1}))}><option value="">All stages</option>{[...stages,'Closed Won','Closed Lost','Closed Hold'].map(x=><option key={x}>{x}</option>)}</Select><Select value={filters.forecast_category} onChange={e=>setFilters(f=>({...f,forecast_category:e.target.value,page:1}))}><option value="">All forecasts</option><option>Pipeline</option><option>Best Case</option><option>Commit</option><option>Closed</option></Select><Select value={filters.region} onChange={e=>setFilters(f=>({...f,region:e.target.value,page:1}))}><option value="">All regions</option>{(data?.regions||[]).map(r=><option key={r} value={r}>{r}</option>)}</Select><button className="icon-btn" onClick={load}><Icon name="refresh"/></button></div><ErrorBanner error={error} onRetry={load}/>{(data?.missing_fx_rates||[]).length>0&&<div className="warning-callout stacked"><strong>Some deals are missing from the {currency} totals</strong><span>No exchange rate is configured for {data.missing_fx_rates.join(', ')}. Those deals still show their own amount on their cards, but are left out of the stage and pipeline totals — add a rate under Admin → Currency to include them.</span></div>}{data&&mode==='board'&&(boardRegions.length===0?<Empty title="No deals match these filters" text="Clear a filter, pick another region, or widen the search."/>:<div className="pipeline-regions">{boardRegions.map(rg=><div className="pipeline-region" key={rg} style={{width:regionWidth(rg)}}><div className="region-band"><h3>{rg}</h3><span>{Object.values(byRegion[rg]||{}).reduce((n,g)=>n+g.count,0)} in this region</span></div><div className="pipeline-board">{regionStages(rg).map(stage=><section className="pipeline-column" key={stage} style={{width:bandWidth(rows.filter(x=>x.status===stage&&regionOf(x)===rg).length)}}><header><div><strong>{stage}</strong><span>{regionTotal(rg,stage).count}</span></div><b title={regionTotal(rg,stage).unrated?`${regionTotal(rg,stage).unrated} deal(s) without an exchange rate are not included`:undefined}>{money(regionTotal(rg,stage).value,currency)}{regionTotal(rg,stage).unrated>0&&<small className="unrated-mark"> +{regionTotal(rg,stage).unrated} unrated</small>}</b></header><div>{rows.filter(x=>x.status===stage&&regionOf(x)===rg).map(o=><button className="deal-card" key={o.id} onClick={()=>openOpp(o)}><div className="deal-head"><span>{o.company_name}</span></div><strong>{o.name}</strong><b>{dealAmount(o)}</b><div className="deal-meta"><span>{o.owner_name}</span><span>{o.probability}%</span></div><div className="deal-foot"><span>Close {dateText(o.expected_close_date)}</span><span className={o.next_follow_up_date&&o.next_follow_up_date<=new Date().toISOString().slice(0,10)?'text-danger':''}>Follow-up {dateText(o.next_follow_up_date)}</span></div><div className="deal-stage"><Pill tone={statusTone(o.status)}>{o.status}</Pill><span>{o.forecast_category}</span></div></button>)}{!rows.some(x=>x.status===stage&&regionOf(x)===rg)&&<div className="column-empty">No deals</div>}</div></section>)}</div>{regionStages(rg).length===0&&<p className="region-none">No open deals in this region.</p>}{emptyStages(rg).length>0&&regionStages(rg).length>0&&<p className="region-none">Nothing in {emptyStages(rg).join(' · ')}</p>}</div>)}</div>)}{data&&mode==='list'&&<section className="panel table-panel"><div className="opportunity-list">{rows.map(o=><button key={o.id} onClick={()=>openOpp(o)}><div><strong>{o.company_name}</strong><span>{o.name}</span></div><span>{o.owner_name}</span><Pill tone={statusTone(o.status)}>{o.status}</Pill><Pill tone="info">{o.forecast_category}</Pill><span>{dateText(o.expected_close_date)}</span><b>{dealAmount(o)}</b><Icon name="chevron"/></button>)}</div><Pagination page={data.page} pages={data.pages} onPage={page=>setFilters(f=>({...f,page}))}/></section>}<Modal open={!!detail} onClose={()=>{setDetail(null);setEdit(false)}} title={detail?.opportunity?.name||'Opportunity'} eyebrow={detail?.opportunity?.company_name} size="xl">{detail&&<div className="opp-drawer"><div className="opp-summary"><div><span>Value</span><strong>{drawerValue(detail.opportunity)}</strong></div><div><span>Stage</span><strong>{detail.opportunity.status}</strong></div><div><span>Forecast</span><strong>{detail.opportunity.forecast_category}</strong></div><div><span>Probability</span><strong>{detail.opportunity.probability}%</strong></div><div><span>Owner</span><strong>{detail.opportunity.owner_name}</strong></div><div><span>Expected close</span><strong>{dateText(detail.opportunity.expected_close_date)}</strong></div></div><div className="inline-head"><div><h3>Commercial controls</h3><p>Update stage, confidence and outcome rules.</p></div>{canEdit?<Button variant="soft" onClick={()=>{setEdit(x=>!x);setForm({})}}>{edit?'Cancel edit':'Edit opportunity'}</Button>:<span className="subtle">{roleCanEdit?`Editing opportunities from this board is limited to another login — you are signed in as ${user?.email||'an unknown account'}.`:'Your role can view this opportunity but not edit it.'}</span>}</div>{edit&&canEdit&&<form className="edit-opportunity" onSubmit={update}><div className="form-grid"><Field label="Status" hint={canClose?undefined:'Closing needs opportunity-close permission'}><Select defaultValue={detail.opportunity.status} onChange={e=>setForm(f=>({...f,status:e.target.value}))}>{stageOptions(detail.opportunity.status).map(x=><option key={x}>{x}</option>)}</Select></Field><Field label="Forecast category"><Select defaultValue={detail.opportunity.forecast_category} onChange={e=>setForm(f=>({...f,forecast_category:e.target.value}))}><option>Pipeline</option><option>Best Case</option><option>Commit</option><option>Closed</option></Select></Field><Field label={`Amount (${form.currency||detail.opportunity.currency})`} hint={lockedNote('amount')}><Input type="number" min="0" disabled={readonly.has('amount')} defaultValue={detail.opportunity.amount} onChange={e=>setForm(f=>({...f,amount:Number(e.target.value)}))}/></Field><Field label="Currency" hint={lockedNote('currency')}><Select disabled={readonly.has('currency')} defaultValue={detail.opportunity.currency} onChange={e=>setForm(f=>({...f,currency:e.target.value}))}>{[...new Set([detail.opportunity.currency,...fx.options])].map(c=><option key={c} value={c}>{c}{c===corporate?" (corporate)":""}</option>)}</Select></Field><Field label="Probability" hint={lockedNote('probability')}><Input type="number" min="0" max="100" disabled={readonly.has('probability')} defaultValue={detail.opportunity.probability} onChange={e=>setForm(f=>({...f,probability:Number(e.target.value)}))}/></Field><Field label="Expected close"><Input type="date" defaultValue={detail.opportunity.expected_close_date||''} onChange={e=>setForm(f=>({...f,expected_close_date:e.target.value}))}/></Field><Field label="Next follow-up"><Input type="date" defaultValue={detail.opportunity.next_follow_up_date||''} onChange={e=>setForm(f=>({...f,next_follow_up_date:e.target.value}))}/></Field>{drawerStatus==='Closed Won'&&<Field label="Final deal amount" required hint={lockedNote('final_amount')}><Input required type="number" disabled={readonly.has('final_amount')} defaultValue={detail.opportunity.final_amount??''} onChange={e=>setForm(f=>({...f,final_amount:Number(e.target.value)}))}/></Field>}{drawerStatus==='Closed Lost'&&<Field label="Lost reason" required><Input required defaultValue={detail.opportunity.lost_reason||''} onChange={e=>setForm(f=>({...f,lost_reason:e.target.value}))}/></Field>}{drawerStatus==='Closed Hold'&&<><Field label="Hold reason" required><Input required defaultValue={detail.opportunity.hold_reason||''} onChange={e=>setForm(f=>({...f,hold_reason:e.target.value}))}/></Field><Field label="Review date" required><Input required type="date" defaultValue={detail.opportunity.hold_review_date||''} onChange={e=>setForm(f=>({...f,hold_review_date:e.target.value}))}/></Field></>}<Field label="Remarks" className="span-2" hint={lockedNote('remarks')}><Textarea disabled={readonly.has('remarks')} defaultValue={detail.opportunity.remarks||''} onChange={e=>setForm(f=>({...f,remarks:e.target.value}))}/></Field></div><div className="modal-actions"><Button type="submit">Update opportunity</Button></div></form>}<div className="detail-grid"><article className="detail-card"><h3>Follow-up discipline</h3><div className="followup-list">{detail.followups.map(f=><div key={f.id}><span>{dateText(f.follow_up_date)}</span><div><strong>{f.response||'Follow-up logged'}</strong><small>{f.owner_name} · Next {dateText(f.next_follow_up_date)}</small></div></div>)}{!detail.followups.length&&<Empty title="No follow-ups yet"/>}</div></article><article className="detail-card"><h3>Add follow-up</h3><form onSubmit={addFollowup}><Field label="Response"><Textarea onChange={e=>setForm({response:e.target.value})}/></Field><Field label="Next follow-up"><Input type="date" onChange={e=>setForm(f=>({...f,next_follow_up_date:e.target.value}))}/></Field><Button type="submit" icon="plus">Log follow-up</Button></form></article><article className="detail-card span-2"><h3>Opportunity team</h3><div className="team-row">{detail.team.map(t=><div key={t.user_id}><span className="avatar">{t.name.split(' ').map(s=>s[0]).slice(0,2).join('')}</span><div><strong>{t.name}</strong><span>{t.team_role} · {t.role}</span></div></div>)}{!detail.team.length&&<span>No additional team members.</span>}</div></article></div><div className="modal-actions"><Button variant="ghost" onClick={()=>navigate(`lead/${detail.opportunity.lead_id}`)}>Open Lead 360</Button></div></div>}</Modal><Modal open={saveOpen} onClose={()=>setSaveOpen(false)} title="Save opportunity view" eyebrow="Personal productivity"><Field label="View name"><Input autoFocus value={viewName} onChange={e=>setViewName(e.target.value)} placeholder="e.g. Commit this quarter"/></Field><div className="modal-actions"><Button variant="ghost" onClick={()=>setSaveOpen(false)}>Cancel</Button><Button onClick={saveView}>Save view</Button></div></Modal></>
}
