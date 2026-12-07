import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type GapAssessmentWorkspaceProps = {
  organisationId: string | null;
  organisationName: string;
  userId: string | undefined;
  onOpenApplicabilityReview: () => void;
  onOpenProfile: () => void;
};

type GapItem = {
  id: string;
  gap_assessment_id: string;
  organisation_id: string;
  applicability_decision_id: string;
  obligation_id: string;
  control_design_status: string;
  implementation_status: string;
  operating_effectiveness_status: string;
  control_description: string | null;
  evidence_summary: string | null;
  observation: string | null;
  recommendation: string | null;
  action_owner: string | null;
  target_date: string | null;
  remediation_status: string;
  title?: string;
  article_reference?: string;
  obligation_code?: string;
  requirement_summary?: string;
  source_url?: string;
  domain_title?: string;
};

const effectivenessOptions = [
  ["not_assessed","Not assessed"],
  ["effective","Effective"],
  ["partially_effective","Partially effective"],
  ["ineffective","Ineffective"],
  ["not_applicable","Not applicable"]
];
const remediationOptions = [
  ["not_started","Not started"],
  ["in_progress","In progress"],
  ["completed","Completed"],
  ["risk_accepted","Risk accepted"]
];

export default function GapAssessmentWorkspace({
  organisationId,organisationName,userId,onOpenApplicabilityReview,onOpenProfile
}:GapAssessmentWorkspaceProps) {
  const [review,setReview]=useState<any|null>(null);
  const [assessment,setAssessment]=useState<any|null>(null);
  const [items,setItems]=useState<GapItem[]>([]);
  const [loading,setLoading]=useState(false);
  const [creating,setCreating]=useState(false);
  const [saving,setSaving]=useState<string|null>(null);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [expanded,setExpanded]=useState<string|null>(null);

  const load=useCallback(async()=>{
    if(!supabase||!organisationId||!userId)return;
    setLoading(true);setError("");
    try{
      const {data:approved,error:reviewError}=await supabase
        .from("organisation_applicability_reviews")
        .select("*")
        .eq("organisation_id",organisationId)
        .eq("review_status","approved")
        .order("approved_at",{ascending:false})
        .limit(1)
        .maybeSingle();
      if(reviewError)throw reviewError;
      setReview(approved);
      if(!approved){setAssessment(null);setItems([]);return;}

      const {data:assessmentData,error:assessmentError}=await supabase
        .from("organisation_gap_assessments")
        .select("*")
        .eq("organisation_id",organisationId)
        .eq("applicability_review_id",approved.id)
        .order("created_at",{ascending:false})
        .limit(1)
        .maybeSingle();
      if(assessmentError)throw assessmentError;
      setAssessment(assessmentData);
      if(!assessmentData){setItems([]);return;}

      const {data:itemRows,error:itemError}=await supabase
        .from("organisation_gap_assessment_items")
        .select("*")
        .eq("organisation_id",organisationId)
        .eq("gap_assessment_id",assessmentData.id)
        .order("created_at",{ascending:true});
      if(itemError)throw itemError;
      const rawItems=(itemRows||[]) as GapItem[];
      const ids=rawItems.map(x=>x.obligation_id);
      if(!ids.length){setItems([]);return;}
      const {data:obligations,error:obligationError}=await supabase
        .from("regulatory_obligations")
        .select("id,obligation_code,article_reference,title,requirement_summary,source_url,domain_code")
        .in("id",ids);
      if(obligationError)throw obligationError;
      const {data:domains,error:domainError}=await supabase
        .from("regulatory_obligation_domains")
        .select("code,title");
      if(domainError)throw domainError;
      const domainMap=new Map((domains||[]).map((d:any)=>[d.code,d.title]));
      const obligationMap=new Map((obligations||[]).map((o:any)=>[o.id,o]));
      setItems(rawItems.map(item=>{
        const o=obligationMap.get(item.obligation_id) as any;
        return {...item,...o,domain_title:o?domainMap.get(o.domain_code)||o.domain_code:""};
      }));
    }catch(e){
      setError(e instanceof Error?e.message:"Could not load the gap assessment.");
    }finally{
      setLoading(false);
    }
  },[organisationId,userId]);

  useEffect(()=>{void load();},[load]);

  const createAssessment=async()=>{
    if(!supabase||!review)return;
    setCreating(true);setError("");setNotice("");
    try{
      const {data,error}=await supabase.rpc("create_gap_assessment_from_approved_review",{
        p_review_id:review.id,
        p_title:"AML Regulatory Gap Assessment"
      });
      if(error)throw error;
      if(!data)throw new Error("The gap assessment function did not return an assessment ID.");
      setNotice("Gap assessment created from the independently approved applicability review.");
      await load();
    }catch(e){
      setError(e instanceof Error?e.message:"Could not create the gap assessment.");
    }finally{
      setCreating(false);
    }
  };

  const updateItem=(id:string,key:keyof GapItem,value:string)=>{
    setItems(prev=>prev.map(item=>item.id===id?{...item,[key]:value}:item));
  };

  const saveItem=async(item:GapItem)=>{
    if(!supabase||!userId)return;
    setSaving(item.id);setError("");setNotice("");
    const payload={
      control_design_status:item.control_design_status,
      implementation_status:item.implementation_status,
      operating_effectiveness_status:item.operating_effectiveness_status,
      control_description:item.control_description||null,
      evidence_summary:item.evidence_summary||null,
      observation:item.observation||null,
      recommendation:item.recommendation||null,
      action_owner:item.action_owner||null,
      target_date:item.target_date||null,
      remediation_status:item.remediation_status,
      updated_by:userId,
      updated_at:new Date().toISOString()
    };
    const {error}=await supabase
      .from("organisation_gap_assessment_items")
      .update(payload)
      .eq("id",item.id)
      .eq("organisation_id",organisationId);
    if(error)setError(error.message);
    else setNotice("Assessment item saved. The change is recorded in the organisation audit log.");
    setSaving(null);
  };

  const assessed=items.filter(i=>[i.control_design_status,i.implementation_status,i.operating_effectiveness_status].every(s=>s!=="not_assessed")).length;
  const findings=items.filter(i=>[i.control_design_status,i.implementation_status,i.operating_effectiveness_status].some(s=>s==="partially_effective"||s==="ineffective")).length;

  return <div className="gap-workspace">
    <div className="reg-heading">
      <div><h2>AML Gap Assessment</h2><p>Assess control design, implementation and operating effectiveness against obligations included in the approved applicability review.</p></div>
      <span className="reg-count">{organisationName||"Organisation"}</span>
    </div>
    {!organisationId?<div className="reg-empty"><b>Organisation profile required</b><p>Set up and save the organisation profile before starting compliance assessments.</p><button className="primary" onClick={onOpenProfile}>Open organisation profile</button></div>:
    loading?<div className="reg-empty"><b>Loading gap assessment</b><p>Checking the organisation's approved applicability review and assessment records…</p></div>:
    !review?<div className="reg-empty"><div className="module-icon">☑</div><b>Independent approval required</b><p>A gap assessment can start after the organisation's applicability review has been approved by a different authorised reviewer. Your submitted review can be found in the Approval Queue.</p><button className="primary" onClick={onOpenApplicabilityReview}>Open applicability review</button></div>:
    !assessment?<div className="reg-empty"><div className="module-icon">☑</div><b>Ready to start your AML gap assessment</b><p>Approved applicability review: {new Date(review.approved_at||review.reviewed_at||review.created_at).toLocaleString()}. We will create one assessment item for each Applicable or Potentially Applicable obligation. Not Applicable items are excluded.</p><button className="primary" disabled={creating} onClick={createAssessment}>{creating?"Creating assessment…":"Create gap assessment"}</button></div>:
    <>
      <div className="reg-notice"><b>Assessment scope</b><span>This assessment was generated from an independently approved applicability review. It includes only Applicable and Potentially Applicable obligations. Record actual controls and evidence; do not mark an item effective solely because a policy exists.</span></div>
      <div className="gap-summary">
        <article><small>Assessment items</small><strong>{items.length}</strong></article>
        <article><small>Fully assessed</small><strong>{assessed} / {items.length}</strong></article>
        <article><small>Potential gaps</small><strong>{findings}</strong></article>
      </div>
      {items.map(item=><article className="reg-card gap-item" key={item.id}>
        <div className="reg-card-top">
          <div><span className="reg-code">{item.obligation_code} · {item.article_reference}</span><h3>{item.title}</h3><div className="reg-domain">{item.domain_title}</div></div>
          <span className="reg-status">{assessed && assessed===items.length?"Assessment in progress":item.control_design_status.replace(/_/g," ")}</span>
        </div>
        <p>{item.requirement_summary}</p>
        <button type="button" className="gap-expand" onClick={()=>setExpanded(expanded===item.id?null:item.id)}>{expanded===item.id?"Hide assessment fields":"Assess this obligation"} <span>{expanded===item.id?"−":"＋"}</span></button>
        {expanded===item.id&&<div className="gap-fields">
          <div className="decision-controls gap-status-grid">
            <label><span>Control design</span><select value={item.control_design_status} onChange={e=>updateItem(item.id,"control_design_status",e.target.value)}>{effectivenessOptions.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            <label><span>Implementation</span><select value={item.implementation_status} onChange={e=>updateItem(item.id,"implementation_status",e.target.value)}>{effectivenessOptions.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            <label><span>Operating effectiveness</span><select value={item.operating_effectiveness_status} onChange={e=>updateItem(item.id,"operating_effectiveness_status",e.target.value)}>{effectivenessOptions.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            <label><span>Remediation status</span><select value={item.remediation_status} onChange={e=>updateItem(item.id,"remediation_status",e.target.value)}>{remediationOptions.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
          </div>
          <label className="gap-field"><span>Control description</span><textarea rows={2} value={item.control_description||""} onChange={e=>updateItem(item.id,"control_description",e.target.value)} placeholder="Describe the control that addresses this requirement…"/></label>
          <label className="gap-field"><span>Evidence reviewed / evidence summary</span><textarea rows={2} value={item.evidence_summary||""} onChange={e=>updateItem(item.id,"evidence_summary",e.target.value)} placeholder="List the policy, procedure, sample or record reviewed. Do not upload confidential data here yet…"/></label>
          <label className="gap-field"><span>Observation / identified gap</span><textarea rows={2} value={item.observation||""} onChange={e=>updateItem(item.id,"observation",e.target.value)} placeholder="Document the observed condition and evidence reference…"/></label>
          <label className="gap-field"><span>Recommendation</span><textarea rows={2} value={item.recommendation||""} onChange={e=>updateItem(item.id,"recommendation",e.target.value)} placeholder="Describe the corrective action…"/></label>
          <div className="decision-controls gap-owner-grid">
            <label><span>Action owner</span><input value={item.action_owner||""} onChange={e=>updateItem(item.id,"action_owner",e.target.value)} placeholder="Role or responsible team"/></label>
            <label><span>Target date</span><input type="date" value={item.target_date||""} onChange={e=>updateItem(item.id,"target_date",e.target.value)}/></label>
          </div>
          <div className="decision-footer"><a href={item.source_url} target="_blank" rel="noreferrer">Open official regulatory source ↗</a><button className="secondary" disabled={saving===item.id} onClick={()=>saveItem(item)}>{saving===item.id?"Saving…":"Save assessment item"}</button></div>
        </div>}
      </article>)}
      </>
    }
    {error&&<div className="form-error">{error}</div>}
    {notice&&<div className="form-success">{notice}</div>}
    <p className="reg-footnote">Gap assessments are management and assurance workpapers. Conclusions must be supported by evidence and reviewed by appropriately qualified personnel. The tool does not certify legal compliance.</p>
  </div>;
}
