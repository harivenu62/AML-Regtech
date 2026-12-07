import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";

type RegulatoryWorkspaceProps = {
  active: string;
  organisationId: string | null;
  profile: any;
  userId: string | undefined;
  onOpenProfile: () => void;
  setActive: (page: string) => void;
};

const statusLabels: Record<string,string> = {
  applicable: "Applicable",
  potentially_applicable: "Potentially applicable",
  not_applicable: "Not applicable",
  pending_validation: "Pending validation"
};

export default function RegulatoryWorkspace({active,organisationId,profile,userId,onOpenProfile,setActive}:RegulatoryWorkspaceProps) {
  const [obligations,setObligations]=useState<any[]>([]);
  const [instruments,setInstruments]=useState<any[]>([]);
  const [domains,setDomains]=useState<any[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [reviewId,setReviewId]=useState<string|null>(null);
  const [reviewStatus,setReviewStatus]=useState<string|null>(null);
  const [canApprove,setCanApprove]=useState(false);
  const [approveBusy,setApproveBusy]=useState(false);
  const [drafts,setDrafts]=useState<Record<string,{applicability_status:string;rationale:string}>>({});
  const [saving,setSaving]=useState<string|null>(null);
  const [starting,setStarting]=useState(false);
  const [filter,setFilter]=useState("");
  const [domainFilter,setDomainFilter]=useState("all");
  const [submitBusy,setSubmitBusy]=useState(false);
  const [pendingReviews,setPendingReviews]=useState<any[]>([]);
  const [queueLoading,setQueueLoading]=useState(false);
  const [queueRole,setQueueRole]=useState<string|null>(null);
  const [queueBusy,setQueueBusy]=useState<string|null>(null);
  const [queueNotice,setQueueNotice]=useState("");

  useEffect(()=>{
    let alive=true;
    const load=async()=>{
      if(!supabase||!userId)return;
      setLoading(true);setError("");
      const [o,i,d]=await Promise.all([
        supabase.from("regulatory_obligations").select("*").order("obligation_code"),
        supabase.from("regulatory_instruments").select("*").order("short_name"),
        supabase.from("regulatory_obligation_domains").select("*").order("display_order")
      ]);
      if(!alive)return;
      const e=o.error||i.error||d.error;
      if(e)setError(e.message);
      else {setObligations(o.data||[]);setInstruments(i.data||[]);setDomains(d.data||[]);}
      setLoading(false);
    };
    void load();
    return ()=>{alive=false};
  },[userId]);

  useEffect(()=>{
    let alive=true;
    const loadReview=async()=>{
      if(!supabase||!organisationId||!userId||!obligations.length)return;
      const {data,error:reviewError}=await supabase.from("organisation_applicability_reviews").select("*").eq("organisation_id",organisationId).order("created_at",{ascending:false}).limit(1).maybeSingle();
      if(!alive)return;
      if(reviewError){setError(reviewError.message);return;}
      if(!data){setReviewId(null);setReviewStatus(null);setCanApprove(false);setDrafts({});return;}
      setReviewId(data.id);
      setReviewStatus(data.review_status);
      const {data:membership,error:membershipError}=await supabase.from("organisation_members").select("role").eq("organisation_id",organisationId).eq("user_id",userId).maybeSingle();
      if(!alive)return;
      if(membershipError){setError(membershipError.message);return;}
      setCanApprove(Boolean(membership && ["platform_admin","organisation_admin","cco"].includes(membership.role) && data.reviewer_id!==userId));
      const {data:decisionRows,error:decisionError}=await supabase.from("applicability_decisions").select("*").eq("review_id",data.id);
      if(!alive)return;
      if(decisionError){setError(decisionError.message);return;}
      const next:Record<string,{applicability_status:string;rationale:string}>={};
      (decisionRows||[]).forEach((row:any)=>{next[row.obligation_id]={applicability_status:row.applicability_status,rationale:row.rationale||""};});
      setDrafts(next);
    };
    void loadReview();
    return ()=>{alive=false};
  },[organisationId,userId,obligations.length]);

  const loadApprovalQueue=useCallback(async()=>{
    if(!supabase||!organisationId||!userId)return;
    setQueueLoading(true);setError("");setQueueNotice("");
    try{
      const {data:membership,error:membershipError}=await supabase
        .from("organisation_members").select("role")
        .eq("organisation_id",organisationId).eq("user_id",userId).maybeSingle();
      if(membershipError)throw membershipError;
      setQueueRole(membership?.role||null);
      const {data,error:reviewError}=await supabase
        .from("organisation_applicability_reviews")
        .select("id,organisation_id,review_status,reviewer_id,reviewed_at,approved_by,approved_at,created_at,profile_snapshot,organisations(legal_name)")
        .eq("organisation_id",organisationId)
        .eq("review_status","pending_approval")
        .order("reviewed_at",{ascending:true});
      if(reviewError)throw reviewError;
      setPendingReviews(data||[]);
    }catch(e){
      setError(e instanceof Error?e.message:"Could not load the independent approval queue.");
    }finally{setQueueLoading(false);}
  },[organisationId,userId]);

  useEffect(()=>{
    if(active==="Approval Queue")void loadApprovalQueue();
  },[active,loadApprovalQueue]);

  const openQueuedReview=async(review:any)=>{
    if(!supabase||!organisationId||!userId)return;
    setQueueBusy(review.id);setError("");setQueueNotice("");
    try{
      const {data:decisionRows,error:decisionError}=await supabase
        .from("applicability_decisions").select("*")
        .eq("review_id",review.id)
        .eq("organisation_id",organisationId);
      if(decisionError)throw decisionError;
      const next:Record<string,{applicability_status:string;rationale:string}>={};
      (decisionRows||[]).forEach((row:any)=>{
        next[row.obligation_id]={
          applicability_status:row.applicability_status,
          rationale:row.rationale||""
        };
      });
      setReviewId(review.id);
      setReviewStatus(review.review_status);
      setCanApprove(Boolean(["platform_admin","organisation_admin","cco"].includes(queueRole||"")&&review.reviewer_id!==userId));
      setDrafts(next);
      setActive("Applicability Review");
    }catch(e){
      setError(e instanceof Error?e.message:"Could not load the selected review details.");
    }finally{
      setQueueBusy(null);
    }
  };

  const approveQueuedReview=async(review:any)=>{
    if(!supabase||!userId)return;
    if(review.reviewer_id===userId){setError("You cannot approve a review that you submitted. A different authorised organisation administrator or CCO must approve it.");return;}
    setQueueBusy(review.id);setError("");setQueueNotice("");
    try{
      const {error}=await supabase.rpc("approve_applicability_review",{p_review_id:review.id});
      if(error)throw error;
      setQueueNotice("Applicability review approved. It is now available for the gap assessment.");
      setPendingReviews(prev=>prev.filter(item=>item.id!==review.id));
      if(review.id===reviewId)setReviewStatus("approved");
    }catch(e){
      setError(e instanceof Error?e.message:"Could not approve the applicability review.");
    }finally{setQueueBusy(null);}
  };

  const filtered=useMemo(()=>obligations.filter(o=>{
    const text=(o.obligation_code+" "+o.article_reference+" "+o.title+" "+o.requirement_summary).toLowerCase();
    return text.includes(filter.toLowerCase())&&(domainFilter==="all"||o.domain_code===domainFilter);
  }),[obligations,filter,domainFilter]);

  const startReview=async()=>{
    if(!supabase||!organisationId||!userId){setError("Save an organisation profile before starting an applicability review.");return;}
    setStarting(true);setError("");
    try{
      const {data:review,error:reviewError}=await supabase.from("organisation_applicability_reviews").insert({
        organisation_id:organisationId,review_status:"in_progress",reviewer_id:userId,
        profile_snapshot:{legalName:profile.legalName,country:profile.country,entityType:profile.entityType,sector:profile.sector,activities:profile.activities,customerTypes:profile.customerTypes,products:profile.products,channels:profile.channels,countries:profile.countries,transactions:profile.transactions,volume:profile.volume}
      }).select("id").single();
      if(reviewError)throw reviewError;
      setReviewId(review.id);
      setReviewStatus("in_progress");
      setCanApprove(false);
      const next:Record<string,{applicability_status:string;rationale:string}>={};
      obligations.forEach(o=>{next[o.id]={applicability_status:"pending_validation",rationale:""};});
      setDrafts(next);
      const rows=obligations.map(o=>({review_id:review.id,organisation_id:organisationId,obligation_id:o.id,applicability_status:"pending_validation",rationale:"",decision_basis:"human_review_required",reviewer_id:userId}));
      if(rows.length){const {error:insertError}=await supabase.from("applicability_decisions").insert(rows);if(insertError)throw insertError;}
    }catch(e){setError(e instanceof Error?e.message:"Could not start applicability review.");}
    finally{setStarting(false);}
  };

  const setDraft=(id:string,key:"applicability_status"|"rationale",value:string)=>{
    setDrafts(prev=>({...prev,[id]:{applicability_status:prev[id]?.applicability_status||"pending_validation",rationale:prev[id]?.rationale||"",[key]:value}}));
  };

  const saveDecision=async(obligation:any)=>{
    if(!supabase||!organisationId||!reviewId||!userId)return;
    const draft=drafts[obligation.id]||{applicability_status:"pending_validation",rationale:""};
    if(draft.applicability_status!=="pending_validation"&&!draft.rationale.trim()){
      setError("Add a rationale before saving an applicability decision other than Pending validation.");return;
    }
    setSaving(obligation.id);setError("");
    const reviewed=draft.applicability_status==="pending_validation"?null:new Date().toISOString();
    const {error}=await supabase.from("applicability_decisions").upsert({
      review_id:reviewId,organisation_id:organisationId,obligation_id:obligation.id,
      applicability_status:draft.applicability_status,rationale:draft.rationale.trim()||null,
      decision_basis:draft.applicability_status==="pending_validation"?"human_review_required":"manual_assessment",
      reviewer_id:userId,reviewed_at:reviewed,updated_at:new Date().toISOString()
    },{onConflict:"review_id,obligation_id"});
    if(error)setError(error.message);
    setSaving(null);
  };

  const submitReview=async()=>{
    if(!supabase||!reviewId||!userId||!organisationId)return;
    const incomplete=obligations.filter(o=>(drafts[o.id]?.applicability_status||"pending_validation")==="pending_validation");
    if(incomplete.length){setError("Resolve every Pending validation decision before submission. Unresolved items must remain pending and be escalated separately; they are not confirmed or excluded.");return;}
    if(obligations.some(o=>!drafts[o.id]?.rationale?.trim())){setError("Each decision needs a documented rationale.");return;}
    setSubmitBusy(true);setError("");setQueueNotice("");
    try{
      const rows=obligations.map(o=>({
        obligation_id:o.id,
        applicability_status:drafts[o.id].applicability_status,
        rationale:drafts[o.id].rationale.trim()
      }));
      const {data,error}=await supabase.rpc("submit_applicability_review",{
        p_review_id:reviewId,
        p_decisions:rows
      });
      if(error)throw error;
      if(data!==reviewId)throw new Error("The database did not confirm the submitted review ID.");
      setReviewStatus("pending_approval");
      setCanApprove(false);
      setQueueNotice("Review submitted successfully and is awaiting approval by a different authorised organisation administrator or CCO.");
    }catch(e){
      setError(e instanceof Error?e.message:"Could not submit the applicability review for approval.");
    }finally{setSubmitBusy(false);}
  };

  const approveReview=async()=>{
    if(!supabase||!reviewId||!canApprove||reviewStatus!=="pending_approval")return;
    setApproveBusy(true);setError("");setQueueNotice("");
    try{
      const {error}=await supabase.rpc("approve_applicability_review",{p_review_id:reviewId});
      if(error)throw error;
      setReviewStatus("approved");
      setQueueNotice("Applicability review approved successfully. It is now available in Gap Assessment.");
    }catch(e){
      setError(e instanceof Error?e.message:"Could not approve the applicability review.");
    }finally{
      setApproveBusy(false);
    }
  };

  const instrumentStatus=(s:string)=>s==="adopted_legislation"?"Adopted legislation":s.replace(/_/g," ");
  return <div className="reg-workspace">
    {active==="Approval Queue"?<>
      <div className="reg-heading"><div><h2>Independent Approval Queue</h2><p>Review applicability assessments submitted by other members of this organisation.</p></div><span className="reg-count">{pendingReviews.length} awaiting approval</span></div>
      <div className="reg-notice"><b>Who can approve?</b><span>Only a different user with the organisation_admin, cco or platform_admin role can approve a submitted review. The original reviewer cannot approve their own work. Open the submitted review to inspect each recorded decision and rationale; the approval action appears on the detailed review screen.</span></div>
      {!organisationId?<div className="reg-empty"><b>Organisation profile required</b><p>Sign in to an organisation workspace to view its approval queue.</p><button className="primary" onClick={onOpenProfile}>Open organisation profile</button></div>:
      queueLoading?<div className="reg-empty"><b>Loading approval queue…</b><p>Checking pending reviews and your organisation role.</p></div>:
      !["platform_admin","organisation_admin","cco"].includes(queueRole||"")?<div className="reg-empty"><b>Approval permission required</b><p>Your current organisation role is {queueRole||"not assigned"}. Ask an organisation administrator to assign you the CCO or organisation administrator role. You must also be a different user from the person who submitted the review.</p></div>:
      pendingReviews.length===0?<div className="reg-empty"><b>No reviews awaiting your approval</b><p>When another authorised team member submits an applicability review, it will appear here.</p><button className="secondary" onClick={()=>void loadApprovalQueue()}>Refresh queue</button></div>:
      pendingReviews.map(review=><article className="reg-card" key={review.id}>
        <div className="reg-card-top"><div><span className="reg-code">REVIEW · {review.id.slice(0,8).toUpperCase()}</span><h3>{review.organisations?.legal_name||"Organisation applicability review"}</h3></div><span className="reg-status">Pending approval</span></div>
        <div className="reg-facts">
          <div><small>Submitted</small><b>{review.reviewed_at?new Date(review.reviewed_at).toLocaleString():"Not recorded"}</b></div>
          <div><small>Reviewer user ID</small><b>{review.reviewer_id?.slice(0,8)||"Not recorded"}</b></div>
          <div><small>Your role</small><b>{queueRole}</b></div>
        </div>
        <p>{review.reviewer_id===userId
          ?"You submitted this review. You can inspect your saved decisions, but this account cannot approve it. Sign in with a different authorised CCO or organisation administrator account."
          :"This review was submitted by another member. Open it to inspect the organisation profile, decisions and rationale before independent approval."}</p>
        <div className="decision-footer"><button className={review.reviewer_id===userId?"secondary":"primary"} disabled={queueBusy===review.id} onClick={()=>openQueuedReview(review)}>{queueBusy===review.id?"Loading review…":review.reviewer_id===userId?"View my submitted review →":"Review submission →"}</button></div>
        {review.reviewer_id===userId&&<div className="reg-notice"><b>Action required from a second user</b><span>This item remains pending until a different user with the organisation_admin, cco or platform_admin role reviews and approves it. Do not try to approve it from this account. To continue testing, sign out and use the second authorised account.</span></div>}
      </article>)}
    </>:active==="Regulatory Intelligence"?<>
      <div className="reg-heading"><div><h2>Regulatory instrument register</h2><p>Primary EU AML instruments with official source links and clearly differentiated legal status.</p></div><span className="reg-count">{instruments.length} instruments</span></div>
      <div className="reg-notice"><b>Source and status discipline</b><span>Adopted legislation is separated from draft technical standards, consultations and guidance. A source-verified instrument does not automatically mean every downstream obligation or entity-specific application has been validated.</span></div>
      {loading?<p className="reg-muted">Loading regulatory instruments…</p>:instruments.map(item=><article className="reg-card" key={item.code}>
        <div className="reg-card-top"><div><span className="reg-code">{item.code}</span><h3>{item.short_name}</h3></div><span className={item.validation_status==="source_verified"?"reg-status verified":"reg-status"}>{item.validation_status.replace(/_/g," ")}</span></div>
        <p className="reg-title">{item.official_title}</p><div className="reg-facts">
          <div><small>Legal status</small><b>{instrumentStatus(item.legal_status)}</b></div>
          <div><small>General application</small><b>{item.general_application_date||"Not recorded"}</b></div>
          <div><small>Transposition deadline</small><b>{item.transposition_deadline||"Not applicable / not recorded"}</b></div>
        </div>
        {item.validation_note&&<p className="reg-note">{item.validation_note}</p>}
        <a href={item.source_url} target="_blank" rel="noreferrer">Open official source ↗</a>
      </article>)}
      <div className="reg-notice"><b>AMLA regulatory development tracker</b><span>AMLA's official instruments page was last updated 30 November 2026. It lists consultations, closed consultations and final reports on draft RTS/ITS/Guidelines separately. A final report on draft standards is not itself an adopted Commission instrument.</span><a href="https://www.amla.europa.eu/policy/regulatory-instruments_en" target="_blank" rel="noreferrer">Open AMLA regulatory instruments ↗</a></div>
    </>:active==="EU AMLR Obligations"?<>
      <div className="reg-heading"><div><h2>EU AMLR obligations library</h2><p>Starter register with five article-level entries verified against the official AMLR text.</p></div><span className="reg-count">{obligations.length} mapped entries</span></div>
      <div className="reg-notice"><b>Coverage limitation</b><span>The domain catalogue is broader than the currently mapped legal entries. Domains still awaiting article mapping are labels from the project specification, not confirmed standalone legal obligations.</span></div>
      <div className="reg-filters"><input value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Search article, title or requirement…"/><select value={domainFilter} onChange={e=>setDomainFilter(e.target.value)}><option value="all">All domains</option>{domains.map(d=><option key={d.code} value={d.code}>{d.title}</option>)}</select></div>
      {loading?<p className="reg-muted">Loading obligations…</p>:filtered.map(o=><article className="reg-card" key={o.id}>
        <div className="reg-card-top"><div><span className="reg-code">{o.obligation_code} · {o.article_reference}</span><h3>{o.title}</h3></div><span className={o.validation_status==="source_verified"?"reg-status verified":"reg-status"}>{o.validation_status.replace(/_/g," ")}</span></div>
        <p>{o.requirement_summary}</p><div className="reg-domain">{domains.find(d=>d.code===o.domain_code)?.title||o.domain_code}</div>
        {o.applicability_note&&<p className="reg-note">{o.applicability_note}</p>}
        <a href={o.source_url} target="_blank" rel="noreferrer">Read official legislation ↗</a>
      </article>)}
      <h3 className="reg-subheading">Control domain catalogue</h3>
      <div className="reg-domain-grid">{domains.map(d=><div className="reg-domain-card" key={d.code}><b>{d.title}</b><span>{d.validation_status.replace(/_/g," ")}</span></div>)}</div>
    </>:<>
      <div className="reg-heading"><div><h2>Organisation applicability review</h2><p>Record a reasoned human decision for each mapped AMLR obligation. The system does not infer legal scope from sector labels alone.</p></div><span className="reg-count">{reviewId?(reviewStatus||"Review in progress").replace(/_/g," "):"Not started"}</span></div>
      {!organisationId?<div className="reg-empty"><b>Organisation profile required</b><p>Complete and save the organisation profile before assessing applicability.</p><button className="primary" onClick={onOpenProfile}>Open organisation profile</button></div>:
      (!reviewId||reviewStatus==="approved"||reviewStatus==="closed")?<div className="reg-empty"><b>{reviewId?"Start a new applicability review":"Start an applicability review"}</b><p>{reviewId?"The previous review is "+(reviewStatus||"closed")+". A new review will capture the current organisation profile and create fresh pending decisions.":"The review will capture the current organisation profile and create a pending decision record for each verified article-level obligation."}</p><button className="primary" disabled={starting||!obligations.length} onClick={startReview}>{starting?"Creating review…":"Start applicability review"}</button></div>:
      <>
        <div className="reg-notice"><b>Decision rules</b><span>Use Applicable, Potentially applicable, Not applicable or Pending validation. Every confirmed or excluded decision requires a rationale. Not applicable decisions must explain the scope basis. Pending decisions are not treated as compliant or excluded. Once submitted for approval, this review becomes read-only for the reviewer.</span></div>
        {obligations.map(o=>{const d=drafts[o.id]||{applicability_status:"pending_validation",rationale:""};return <article className="reg-card" key={o.id}>
          <div className="reg-card-top"><div><span className="reg-code">{o.obligation_code} · {o.article_reference}</span><h3>{o.title}</h3></div><span className="reg-status">{statusLabels[d.applicability_status]}</span></div>
          <p>{o.requirement_summary}</p>
          <div className="decision-controls"><label><span>Applicability decision</span><select value={d.applicability_status} disabled={reviewStatus!=="in_progress"} onChange={e=>setDraft(o.id,"applicability_status",e.target.value)}>{Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label><span>Rationale / supporting profile facts</span><textarea rows={3} value={d.rationale} disabled={reviewStatus!=="in_progress"} onChange={e=>setDraft(o.id,"rationale",e.target.value)} placeholder="Explain the scope decision and facts relied upon…"/></label></div>
          <div className="decision-footer"><a href={o.source_url} target="_blank" rel="noreferrer">Official article source ↗</a><button className="secondary" disabled={saving===o.id||reviewStatus!=="in_progress"} onClick={()=>saveDecision(o)}>{saving===o.id?"Saving…":"Save decision"}</button></div>
        </article>})}
        {reviewStatus==="in_progress"?<div className="review-submit"><button className="primary" disabled={submitBusy} onClick={submitReview}>{submitBusy?"Submitting…":"Submit completed review for approval"}</button><span>All mapped obligations must have a resolved decision and documented rationale before submission.</span></div>:
        reviewStatus==="pending_approval"?<div className="review-submit review-state-panel">
          <div className="reg-notice"><b>Pending independent approval</b><span>{canApprove
            ?"You are viewing this as a different authorised reviewer. Inspect the organisation profile and every decision above, then approve only when satisfied."
            :"This is your submitted review. It is read-only and cannot be approved by this account. A different organisation administrator or CCO must sign in and complete the approval."
          }</span></div>
          <div className="decision-footer">
            <button className="secondary" type="button" onClick={()=>setActive("Approval Queue")}>← Back to Approval Queue</button>
            {canApprove&&<button className="primary" disabled={approveBusy} onClick={approveReview}>{approveBusy?"Approving…":"Approve review"}</button>}
          </div>
        </div>:
        reviewStatus==="approved"?<div className="reg-notice"><b>Review approved</b><span>An authorised independent reviewer has approved this applicability review. The decisions are locked. You can proceed to Gap Assessment.</span><button className="primary" onClick={()=>setActive("Gap Assessment")}>Open Gap Assessment →</button></div>:
        <div className="reg-notice"><b>Review is read-only</b><span>This review is no longer accepting changes.</span></div>}
      </>}
    </>}
    {error&&<div className="form-error">{error}</div>}{queueNotice&&<div className="form-success">{queueNotice}</div>}
    <p className="reg-footnote">Legal content and entity applicability must be reviewed by an appropriately qualified compliance/legal professional. This module is a compliance workflow tool, not a legal opinion or certification.</p>
  </div>;
}
