import { useEffect, useState } from "react";
import { useAuth } from "./components/AuthGate";
import { supabase } from "./lib/supabase";
import { EU_MEMBER_STATES } from "./data/eu-countries";
import RegulatoryWorkspace from "./components/RegulatoryWorkspace";
import GapAssessmentWorkspace from "./components/GapAssessmentWorkspace";
import TeamManagementWorkspace from "./components/TeamManagementWorkspace";
const nav=["Dashboard","Organisation Profile","Team Management","Regulatory Intelligence","EU AMLR Obligations","Applicability Review","Approval Queue","Country Compliance","Gap Assessment","Risk Assessment","Remediation Tracker","Regulatory Change","AML Policy Builder","AML Audit","Evidence Repository","Reports","AI AML Assistant","Settings"];
const countries=EU_MEMBER_STATES.map(c=>c.name);
const sectors=["Banking","Payment services / E-money","Investment services","Insurance","Crypto-asset services","Real estate","Accounting / audit / tax advisory","Legal services","Trust or company services","Other"];
const blank={legalName:"",country:"",address:"",entityType:"",sector:"",activities:"",regulator:"",licence:"",group:"",branches:"0",countries:[] as string[],customerTypes:"",products:"",channels:"",transactions:"",volume:"",framework:""};
type Profile=typeof blank;
type MembershipRow={organisation_id:string;role:string;organisations:{id:string;legal_name:string;registered_country:string;registered_address:string|null;entity_type:string;business_sector:string}|null};
type OrganisationProfileRow={organisation_id:string;regulator:string|null;licence_type:string|null;group_structure:string|null;branch_count:number;business_activities:string|null;customer_types:string|null;products_services:string|null;delivery_channels:string|null;countries_of_operation:string[];transaction_types:string|null;estimated_transaction_volume:string|null;existing_aml_framework:string|null};
export default function App(){
 const {user}=useAuth();
 const [inviteId,setInviteId]=useState<string|null>(()=>new URLSearchParams(window.location.search).get("invite"));
 const [active,setActive]=useState(()=>new URLSearchParams(window.location.search).has("invite")?"Team Management":"Dashboard"),[search,setSearch]=useState(""),[profile,setProfile]=useState<Profile>(blank),[step,setStep]=useState(0),[saved,setSaved]=useState(false),[errors,setErrors]=useState(""),[organisationId,setOrganisationId]=useState<string|null>(null),[memberships,setMemberships]=useState<MembershipRow[]>([]),[currentRole,setCurrentRole]=useState<string|null>(null),[saving,setSaving]=useState(false),[loadingProfile,setLoadingProfile]=useState(false),[workspaceMenuOpen,setWorkspaceMenuOpen]=useState(false),[helpOpen,setHelpOpen]=useState(false);
 const loadWorkspace=async(preferredId?:string)=>{
  if(!supabase||!user)return;
  setLoadingProfile(true);setErrors("");
  try{
   const {data,error}=await supabase.from("organisation_members").select("organisation_id,role,organisations!inner(id,legal_name,registered_country,registered_address,entity_type,business_sector)").eq("user_id",user.id).order("joined_at",{ascending:true});
   if(error)throw error;
   const rows=(data||[]) as unknown as MembershipRow[];
   setMemberships(rows);
   if(!rows.length){setOrganisationId(null);setCurrentRole(null);setProfile(blank);setSaved(false);return;}
   const selected=rows.find(x=>x.organisation_id===preferredId)||rows.find(x=>x.organisation_id===organisationId)||rows[0];
   if(!selected?.organisations)throw new Error("The selected organisation could not be loaded.");
   const {data:profileData,error:profileError}=await supabase.from("organisation_profiles").select("*").eq("organisation_id",selected.organisation_id).maybeSingle();
   if(profileError)throw profileError;
   const org=selected.organisations;const p=profileData as OrganisationProfileRow|null;
   setOrganisationId(selected.organisation_id);setCurrentRole(selected.role);
   setProfile({...blank,legalName:org.legal_name||"",country:EU_MEMBER_STATES.find(x=>x.code===org.registered_country?.trim())?.name||"",address:org.registered_address||"",entityType:org.entity_type||"",sector:org.business_sector||"",regulator:p?.regulator||"",licence:p?.licence_type||"",group:p?.group_structure||"",branches:String(p?.branch_count??0),activities:p?.business_activities||"",customerTypes:p?.customer_types||"",products:p?.products_services||"",channels:p?.delivery_channels||"",countries:(p?.countries_of_operation||[]).map(code=>EU_MEMBER_STATES.find(x=>x.code===code.trim())?.name||code),transactions:p?.transaction_types||"",volume:p?.estimated_transaction_volume||"",framework:p?.existing_aml_framework||""});
   setSaved(true);
  }catch(e){setErrors(e instanceof Error?e.message:"Could not load organisation profile.");}
  finally{setLoadingProfile(false);}
 };
 useEffect(()=>{void loadWorkspace();},[user?.id]);
 const selectWorkspace=async(id:string)=>{await loadWorkspace(id);setActive("Dashboard");setWorkspaceMenuOpen(false)};
 const handleInviteAccepted=async(id:string)=>{
  const url=new URL(window.location.href);url.searchParams.delete("invite");window.history.replaceState({},document.title,url.pathname+url.search);
  setInviteId(null);await loadWorkspace(id);setActive("Dashboard");
 };
 const update=(k:keyof Profile,v:Profile[keyof Profile])=>{setProfile(p=>({...p,[k]:v}));setSaved(false)};
 const save=async()=>{
  if(!profile.legalName.trim()||!profile.country||!profile.sector||!profile.entityType){
    setErrors("Please complete legal entity name, country, entity type and business sector.");
    return;
  }
  if(!supabase||!user){
    setErrors("Supabase is not configured or you are not signed in.");
    return;
  }
  setSaving(true);
  setErrors("");
  let stage="Validating organisation details";
  try{
    const country=EU_MEMBER_STATES.find(x=>x.name===profile.country)?.code;
    if(!country) throw new Error("Please choose a supported EU registered country.");

    const operatingCountryCodes=profile.countries
      .map(name=>EU_MEMBER_STATES.find(x=>x.name===name)?.code)
      .filter((code):code is string=>Boolean(code));

    let id=organisationId;
    if(!id){
      stage="Creating organisation, creator membership and profile";
      const {data,error}=await supabase.rpc("create_organisation_with_profile",{
        p_legal_name:profile.legalName.trim(),
        p_registered_country:country,
        p_registered_address:profile.address||null,
        p_entity_type:profile.entityType,
        p_business_sector:profile.sector,
        p_regulator:profile.regulator||null,
        p_licence_type:profile.licence||null,
        p_group_structure:profile.group||null,
        p_branch_count:Math.max(0,Number(profile.branches)||0),
        p_business_activities:profile.activities||null,
        p_customer_types:profile.customerTypes||null,
        p_products_services:profile.products||null,
        p_delivery_channels:profile.channels||null,
        p_countries_of_operation:operatingCountryCodes,
        p_transaction_types:profile.transactions||null,
        p_estimated_transaction_volume:profile.volume||null,
        p_existing_aml_framework:profile.framework||null
      });
      if(error) throw error;
      if(typeof data!=="string"||!data) throw new Error("The database function completed without returning an organisation ID.");
      id=data;
      setOrganisationId(id);
    }else{
      stage="Updating organisation record";
      const {data,error}=await supabase.from("organisations").update({
        legal_name:profile.legalName.trim(),
        registered_country:country,
        registered_address:profile.address||null,
        entity_type:profile.entityType,
        business_sector:profile.sector,
        updated_at:new Date().toISOString()
      }).eq("id",id).select("id").maybeSingle();
      if(error) throw error;
      if(!data?.id) throw new Error("No organisation row was updated. Your account may not have the required organisation-editor role. Check the user's role in organisation_members.");
      
      stage="Saving the AML organisation profile";
      const payload={
        organisation_id:id,
        regulator:profile.regulator||null,
        licence_type:profile.licence||null,
        group_structure:profile.group||null,
        branch_count:Math.max(0,Number(profile.branches)||0),
        business_activities:profile.activities||null,
        customer_types:profile.customerTypes||null,
        products_services:profile.products||null,
        delivery_channels:profile.channels||null,
        countries_of_operation:operatingCountryCodes,
        transaction_types:profile.transactions||null,
        estimated_transaction_volume:profile.volume||null,
        existing_aml_framework:profile.framework||null,
        updated_by:user.id,
        updated_at:new Date().toISOString()
      };
      const {error:profileError}=await supabase.from("organisation_profiles").upsert(payload,{onConflict:"organisation_id"});
      if(profileError) throw profileError;

      stage="Writing the audit event";
      const {error:auditError}=await supabase.from("audit_events").insert({
        organisation_id:id,
        actor_id:user.id,
        event_type:"organisation_profile_updated",
        entity_type:"organisation_profile",
        entity_id:id,
        metadata:{profile_version:1}
      });
      if(auditError) throw auditError;
    }

    setSaved(true);
    setErrors("");
    // Refresh the creator's membership and role after atomic organisation onboarding.
    if(id) await loadWorkspace(id);
    setActive("Dashboard");
  }catch(e){
    const details=typeof e==="object"&&e!==null
      ? e as {message?:unknown;details?:unknown;hint?:unknown;code?:unknown}
      : null;
    const message=e instanceof Error?e.message:
      [details?.message,details?.details,details?.hint,details?.code?("Code: "+String(details.code)):null]
        .filter(Boolean).map(String).join(" | ") || String(e);
    setErrors(stage+": "+message);
  }finally{
    setSaving(false);
  }
};
 const title=active==="Dashboard"?"Compliance overview":active;
 const steps=["Entity details","Business profile","AML exposure","Review"];
 const field=(label:string,key:keyof Profile,placeholder="",required=false)=><label className="field"><span>{label}{required&&" *"}</span><input value={String(profile[key]??"")} placeholder={placeholder} onChange={e=>update(key,e.target.value)}/></label>;
 const select=(label:string,key:keyof Profile,options:string[],required=false)=><label className="field"><span>{label}{required&&" *"}</span><select value={String(profile[key]??"")} onChange={e=>update(key,e.target.value)}><option value="">Select…</option>{options.map(o=><option key={o}>{o}</option>)}</select></label>;
 const textarea=(label:string,key:keyof Profile,placeholder="")=><label className="field full"><span>{label}</span><textarea rows={3} value={String(profile[key]??"")} placeholder={placeholder} onChange={e=>update(key,e.target.value)}/></label>;
 const multi=(label:string,key:"countries",options:string[])=><div className="field full"><span>{label}</span><div className="check-grid">{options.map(c=><label className="check" key={c}><input type="checkbox" checked={profile[key].includes(c)} onChange={e=>update(key,e.target.checked?[...profile[key],c]:profile[key].filter(x=>x!==c))}/>{c}</label>)}</div></div>;
 return <div className="shell"><aside className="sidebar"><div className="brand"><div className="brand-mark">A</div><div><strong>AML EUROPE</strong><small>REGTECH PLATFORM</small></div></div><div className="workspace-wrap">
  <button className="workspace workspace-trigger" type="button" aria-expanded={workspaceMenuOpen} onClick={()=>{setWorkspaceMenuOpen(v=>!v);setHelpOpen(false)}}>
    <span className="workspace-dot"/><span className="workspace-name">{profile.legalName||"Workspace setup required"}</span><span className="chevron">⌄</span>
  </button>
  {workspaceMenuOpen&&<div className="workspace-menu">
    <div className="workspace-menu-label">{profile.legalName||"No organisation selected"}</div>
    {memberships.length>1&&memberships.map(m=><button key={m.organisation_id} type="button" className="workspace-org-choice" onClick={()=>void selectWorkspace(m.organisation_id)}>{m.organisations?.legal_name||"Organisation"} <small>{m.role.replace(/_/g," ")}</small></button>)}
    <button type="button" onClick={()=>{setActive("Dashboard");setWorkspaceMenuOpen(false)}}>Dashboard</button>
    <button type="button" onClick={()=>{setActive("Organisation Profile");setStep(0);setWorkspaceMenuOpen(false)}}>{saved?"View organisation profile":"Set up organisation"}</button>
    {saved&&<button type="button" onClick={()=>{setActive("Applicability Review");setWorkspaceMenuOpen(false)}}>Applicability review</button>}
  </div>}
</div><nav>{nav.map((item,i)=><button key={item} className={`nav-item ${active===item?"active":""}`} onClick={()=>setActive(item)}><span className="nav-icon">{["▦","◉","♙","◈","≡","☑","✓","◎","◇","↗","◷","▤","⌕","▣","▥","✦","⚙","⚙"][i]}</span>{item}</button>)}</nav><div className="sidebar-bottom"><div className="status"><span className="status-dot"/> Regulatory data validation required</div><div className="user"><div className="avatar">HV</div><div><b>{user?.email||"Workspace user"}</b><small>Compliance team</small></div></div></div></aside>
 <main className="main"><header className="topbar"><div className="breadcrumb"><button type="button" className="breadcrumb-home" onClick={()=>setActive("Dashboard")}>Workspace</button> <span>/</span> {active}</div><div className="top-actions"><button className="help" type="button" aria-expanded={helpOpen} onClick={()=>{setHelpOpen(v=>!v);setWorkspaceMenuOpen(false)}}>Help & support</button><div className="avatar small">{user?.email?.slice(0,2).toUpperCase()||"U"}</div><button className="help" onClick={()=>supabase?.auth.signOut()}>Sign out</button>{helpOpen&&<div className="help-popover">
  <b>AML Europe RegTech – Help</b>
  <p>Start by saving your organisation profile. This unlocks the organisation-specific applicability review.</p>
  <button type="button" onClick={()=>{setActive("Organisation Profile");setStep(0);setHelpOpen(false)}}>Organisation setup</button>
  <button type="button" onClick={()=>{setActive("Regulatory Intelligence");setHelpOpen(false)}}>Regulatory intelligence</button>
  <button type="button" onClick={()=>{setActive("EU AMLR Obligations");setHelpOpen(false)}}>EU AMLR obligations</button>
  <a href="https://github.com/harivenu62/AML-Regtech/blob/main/README.md" target="_blank" rel="noreferrer">Documentation and project guide ↗</a>
</div>}</div></header><section className="content"><div className="page-heading"><div><div className="eyebrow">EU AMLR 2027 READINESS</div><h1>{title}</h1><p>Monitor regulatory obligations, assess controls and manage your AML compliance programme.</p></div><button className="primary" onClick={()=>{setActive("Organisation Profile");setStep(0)}}>＋ {saved?"Edit organisation":"Set up organisation"}</button></div>{errors&&<div className="form-error global-error" role="alert">{errors}</div>}
 {active==="Team Management"?<TeamManagementWorkspace organisationId={organisationId} organisationName={profile.legalName} userId={user?.id} userEmail={user?.email} inviteId={inviteId} currentRole={currentRole} onAccepted={handleInviteAccepted}/>:active==="Organisation Profile"?<div className="onboarding"><div className="step-head"><div><h2>Organisation onboarding</h2><p>Tell us about your legal entity to scope potentially relevant AML requirements.</p></div><span className="step-counter">STEP {step+1} OF 4</span></div><div className="step-track">{steps.map((s,i)=><button key={s} className={i===step?"step active":i<step?"step done":"step"} onClick={()=>i<step&&setStep(i)}><span>{i<step?"✓":i+1}</span>{s}</button>)}</div>{loadingProfile&&<p className="auth-help">Loading your saved organisation profile…</p>}{step===0?<div className="form-grid">{field("Legal entity name","legalName","Registered legal name",true)}{select("Registered country","country",countries,true)}{field("Registered address","address","Registered office address")}{select("Legal entity type","entityType",["Public limited company","Private limited company","Branch","Partnership","Sole trader","Foundation / association","Other"],true)}{field("Regulator","regulator","Competent supervisory authority")}{field("Licence type","licence","Licence / authorisation category")}{field("Group structure","group","Parent entity or group details")}{field("Number of branches","branches","0")}</div>:step===1?<div className="form-grid">{select("Business sector","sector",sectors,true)}{textarea("Business activities","activities","Describe the products, services and activities performed.")}{textarea("Customer types","customerTypes","Individuals, corporates, intermediaries…")}{textarea("Products and services","products","List key products and services")}{textarea("Delivery channels","channels","Branches, online, intermediaries…")}{multi("Countries of operation","countries",countries)}</div>:step===2?<div className="form-grid">{textarea("Transaction types","transactions","Transfers, cash, card, crypto-asset…")}{field("Estimated transaction volumes","volume","Approximate annual value / count")}{textarea("Existing AML framework","framework","Current AML policy, risk assessment, monitoring and controls")}{multi("Countries of operation (confirm)","countries",countries)}</div>:<div className="review"><h3>Organisation profile summary</h3><dl>{[["Legal entity",profile.legalName],["Registered country",profile.country],["Entity type",profile.entityType],["Sector",profile.sector],["Regulator",profile.regulator||"Not specified"],["Licence",profile.licence||"Not specified"],["Operating countries",profile.countries.join(", ")||"Not specified"],["Business activities",profile.activities||"Not specified"]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><div className="validation-note"><b>Applicability result: Pending Validation</b><p>This profile is saved as user-provided information. Regulatory scope and national requirements require confirmation against verified official sources before obligations can be classified.</p></div></div>}<div className="form-actions">{step>0&&<button className="secondary" onClick={()=>setStep(s=>s-1)}>← Back</button>}<span/>{step<3?<button className="primary" onClick={()=>{setErrors("");setStep(s=>s+1)}}>Continue →</button>:<button className="primary" disabled={saving||loadingProfile} onClick={save}>{saving?"Saving…":saved?"Save changes":"Save organisation profile"}</button>}</div><div className="local-warning">Development environment: profile records are saved to your configured Supabase project. Do not enter customer personal data or confidential AML evidence until the production security review is complete.</div></div>:active==="Regulatory Intelligence"||active==="EU AMLR Obligations"||active==="Applicability Review"||active==="Approval Queue"?<RegulatoryWorkspace active={active} organisationId={organisationId} profile={profile} userId={user?.id} onOpenProfile={()=>{setActive("Organisation Profile");setStep(0)}} setActive={setActive}/>:active==="Gap Assessment"?<GapAssessmentWorkspace organisationId={organisationId} organisationName={profile.legalName} userId={user?.id} onOpenApplicabilityReview={()=>setActive("Applicability Review")} onOpenProfile={()=>{setActive("Organisation Profile");setStep(0)}}/>:active==="Dashboard"?<><div className="banner"><div className="banner-icon">◷</div><div><b>Prepare for the AMLR application date</b><p>Regulation (EU) 2024/1624 is generally applicable from 10 July 2027. Confirm your entity scope and any applicable exceptions.</p></div><span className="banner-date">10 JUL 2027</span></div><div className="metrics">{[{label:"Organisation profile",value:saved?"Complete":"Not started",note:saved?profile.legalName:"Complete onboarding"},{label:"Applicable obligations",value:"Pending",note:"Requires regulatory validation"},{label:"Assessment completion",value:"0%",note:"No assessments recorded"},{label:"Open findings",value:"0",note:"Across your workspace"}].map(m=><article className="metric" key={m.label}><div className="metric-label">{m.label}</div><strong>{m.value}</strong><small>{m.note}</small></article>)}</div><div className="section-row"><div><h2>Readiness workspace</h2><p>Start with the organisation profile to determine applicable requirements.</p></div><label className="search"><span>⌕</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search workspace"/></label></div><div className="cards">{[{icon:"◉",name:"Organisation applicability",desc:"Define entity type, activities, countries and supervisory context.",action:"Complete profile",target:"Organisation Profile"},{icon:"≡",name:"Regulatory obligations",desc:"Browse EU-wide obligations and verify source and validation status.",action:"Explore obligations",target:"EU AMLR Obligations"},{icon:"☑",name:"AML gap assessment",desc:"Evaluate control design, implementation and operating effectiveness.",action:"Start assessment",target:"Gap Assessment"},{icon:"↗",name:"Remediation actions",desc:"Assign owners, due dates and closure evidence for identified gaps.",action:"Open tracker",target:"Remediation Tracker"}].filter(x=>(x.name+" "+x.desc).toLowerCase().includes(search.toLowerCase())).map(x=><article className="feature-card" key={x.name}><div className="feature-icon">{x.icon}</div><h3>{x.name}</h3><p>{x.desc}</p><button className="text-link" onClick={()=>setActive(x.target)}>{x.action} →</button></article>)}</div></>:<div className="module-panel"><div className="module-icon">◇</div><h2>{active}</h2><p>This module will use the saved organisation profile to scope requirements. Regulatory records remain pending until their official source and applicability are validated.</p><button className="primary" onClick={()=>setActive("Organisation Profile")}>Open organisation profile</button><div className="module-note"><b>Regulatory integrity notice</b><span>Unverified legal content will be marked “Pending Regulatory Validation”. The platform does not provide legal compliance certification.</span></div></div>}
 <footer>AML Europe RegTech <span>•</span> Regulatory content must be validated against official sources. <span>•</span> Not a legal certification.</footer></section></main></div>
}
