import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type Props = {
  organisationId: string | null;
  organisationName: string;
  userId: string | undefined;
  userEmail: string | undefined;
  inviteId: string | null;
  currentRole: string | null;
  onAccepted: (organisationId: string) => void;
};

type Member = {
  member_user_id: string;
  email: string | null;
  display_name: string;
  role: string;
  joined_at: string;
  invited_by: string | null;
};

type Invitation = {
  invitation_id: string;
  invited_email: string;
  invited_role: string;
  invitation_status: string;
  created_at: string;
  expires_at: string;
};

type InviteDetails = {
  organisation_name: string;
  invited_email: string;
  invited_role: string;
  invitation_status: string;
  expires_at: string;
};

const roleOptions = [
  ["organisation_admin","Organisation Administrator"],
  ["cco","Chief Compliance Officer (CCO)"],
  ["mlro","MLRO"],
  ["compliance_analyst","Compliance Analyst"],
  ["aml_auditor","AML Auditor"],
  ["aml_consultant","AML Consultant"],
  ["read_only_reviewer","Read-only Reviewer"]
];

const roleLabel = (role: string) =>
  roleOptions.find(([value]) => value === role)?.[1] ||
  (role === "organisation_admin" ? "Organisation Administrator" :
   role === "platform_admin" ? "Platform Administrator" : role);

export default function TeamManagementWorkspace({
  organisationId,organisationName,userId,userEmail,inviteId,currentRole,onAccepted
}:Props) {
  const [members,setMembers]=useState<Member[]>([]);
  const [invitations,setInvitations]=useState<Invitation[]>([]);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [email,setEmail]=useState("");
  const [role,setRole]=useState("compliance_analyst");
  const [inviteLink,setInviteLink]=useState("");
  const [roleDrafts,setRoleDrafts]=useState<Record<string,string>>({});
  const [confirmRemove,setConfirmRemove]=useState<string|null>(null);
  const [inviteDetails,setInviteDetails]=useState<InviteDetails|null>(null);
  const [loadingInvite,setLoadingInvite]=useState(false);
  const [accepting,setAccepting]=useState(false);

  const isAdmin=["organisation_admin","platform_admin"].includes(currentRole||"");
  const memberCount=members.length;
  const pendingCount=invitations.filter(i=>i.invitation_status==="pending").length;

  const load=useCallback(async()=>{
    if(!supabase||!organisationId||!userId||!isAdmin)return;
    setLoading(true);setError("");setNotice("");
    try{
      const [memberResult,inviteResult]=await Promise.all([
        supabase.rpc("list_organisation_members",{p_organisation_id:organisationId}),
        supabase.rpc("list_organisation_invitations",{p_organisation_id:organisationId})
      ]);
      if(memberResult.error)throw memberResult.error;
      if(inviteResult.error)throw inviteResult.error;
      const nextMembers=(memberResult.data||[]) as Member[];
      setMembers(nextMembers);
      setInvitations((inviteResult.data||[]) as Invitation[]);
      setRoleDrafts(Object.fromEntries(nextMembers.map(m=>[m.member_user_id,m.role])));
    }catch(e){
      setError(e instanceof Error?e.message:"Could not load organisation team details.");
    }finally{setLoading(false);}
  },[organisationId,userId,isAdmin]);

  useEffect(()=>{void load();},[load]);

  useEffect(()=>{
    let active=true;
    const loadInvite=async()=>{
      if(!supabase||!inviteId||!userId)return;
      setLoadingInvite(true);setError("");setInviteDetails(null);
      try{
        const {data,error}=await supabase.rpc("get_organisation_invitation",{p_invitation_id:inviteId});
        if(error)throw error;
        const details=(data||[])[0] as InviteDetails|undefined;
        if(!details){
          throw new Error("This invitation does not match the signed-in email address. Sign out and use the exact email address to which the invitation was issued.");
        }
        if(active)setInviteDetails(details);
      }catch(e){
        if(active)setError(e instanceof Error?e.message:"Could not validate this invitation.");
      }finally{if(active)setLoadingInvite(false);}
    };
    void loadInvite();
    return()=>{active=false};
  },[inviteId,userId]);

  const createInvitation=async()=>{
    if(!supabase||!organisationId||!email.trim())return;
    setBusy(true);setError("");setNotice("");setInviteLink("");
    try{
      const {data,error}=await supabase.rpc("create_organisation_invitation",{
        p_organisation_id:organisationId,
        p_email:email.trim(),
        p_role:role
      });
      if(error)throw error;
      if(typeof data!=="string"||!data)throw new Error("The invitation was not created.");
      const link=new URL("/",window.location.origin);
      link.searchParams.set("invite",data);
      setInviteLink(link.toString());
      setEmail("");
      setNotice("Invitation created. Copy the secure link and share it with the invited person. The link expires in seven days.");
      await load();
    }catch(e){
      setError(e instanceof Error?e.message:"Could not create the invitation.");
    }finally{setBusy(false);}
  };

  const copyLink=async()=>{
    if(!inviteLink)return;
    try{
      await navigator.clipboard.writeText(inviteLink);
      setNotice("Invitation link copied. Share it only with the invited employee.");
    }catch{
      setError("Clipboard access was blocked. Select and copy the invitation link manually.");
    }
  };

  const saveRole=async(member:Member)=>{
    if(!supabase||!organisationId)return;
    const nextRole=roleDrafts[member.member_user_id];
    if(!nextRole||nextRole===member.role)return;
    setBusy(true);setError("");setNotice("");
    try{
      const {error}=await supabase.rpc("update_organisation_member_role",{
        p_organisation_id:organisationId,
        p_user_id:member.member_user_id,
        p_role:nextRole
      });
      if(error)throw error;
      setNotice("Team member role updated and recorded in the audit log.");
      await load();
    }catch(e){
      setError(e instanceof Error?e.message:"Could not update the member role.");
    }finally{setBusy(false);}
  };

  const removeMember=async(member:Member)=>{
    if(!supabase||!organisationId)return;
    setBusy(true);setError("");setNotice("");
    try{
      const {error}=await supabase.rpc("remove_organisation_member",{
        p_organisation_id:organisationId,
        p_user_id:member.member_user_id
      });
      if(error)throw error;
      setConfirmRemove(null);
      setNotice("The user’s access to this organisation has been removed. Their individual sign-in account has not been deleted.");
      await load();
    }catch(e){
      setError(e instanceof Error?e.message:"Could not remove this team member.");
    }finally{setBusy(false);}
  };

  const revokeInvite=async(invitation:Invitation)=>{
    if(!supabase)return;
    setBusy(true);setError("");setNotice("");
    try{
      const {error}=await supabase.rpc("revoke_organisation_invitation",{p_invitation_id:invitation.invitation_id});
      if(error)throw error;
      setNotice("Invitation revoked. Its link can no longer be accepted.");
      await load();
    }catch(e){
      setError(e instanceof Error?e.message:"Could not revoke the invitation.");
    }finally{setBusy(false);}
  };

  const acceptInvite=async()=>{
    if(!supabase||!inviteId||!inviteDetails)return;
    setAccepting(true);setError("");setNotice("");
    try{
      const {data,error}=await supabase.rpc("accept_organisation_invitation",{p_invitation_id:inviteId});
      if(error)throw error;
      if(typeof data!=="string"||!data)throw new Error("The invitation was not accepted.");
      setNotice("Invitation accepted. Your organisation workspace is being opened.");
      onAccepted(data);
    }catch(e){
      setError(e instanceof Error?e.message:"Could not accept the invitation.");
    }finally{setAccepting(false);}
  };

  const expiryText=(value:string)=>new Date(value).toLocaleString();

  if(inviteId){
    return <div className="team-workspace">
      <div className="reg-heading"><div><h2>Accept organisation invitation</h2><p>Join an organisation using the invitation issued to your verified email address.</p></div></div>
      {loadingInvite?<div className="reg-empty"><b>Checking invitation…</b><p>Verifying the invited email and invitation status.</p></div>:
      inviteDetails?<article className="team-invite-card">
        <div className="team-invite-mark">✉</div>
        <span className="reg-code">ORGANISATION INVITATION</span>
        <h3>{inviteDetails.organisation_name}</h3>
        <p>You have been invited to join this organisation as:</p>
        <strong className="team-role-title">{roleLabel(inviteDetails.invited_role)}</strong>
        <div className="team-invite-facts">
          <div><small>Invitation sent to</small><b>{inviteDetails.invited_email}</b></div>
          <div><small>Signed-in account</small><b>{userEmail||"Authenticated user"}</b></div>
          <div><small>Expires</small><b>{expiryText(inviteDetails.expires_at)}</b></div>
        </div>
        <div className="reg-notice"><b>Before accepting</b><span>Confirm that this organisation and role are correct. Acceptance adds this account to the organisation workspace; it does not create a new organisation.</span></div>
        <button className="primary" disabled={accepting||inviteDetails.invitation_status!=="pending"} onClick={acceptInvite}>{accepting?"Accepting invitation…":"Accept invitation"}</button>
      </article>:<div className="reg-empty"><b>Invitation could not be validated</b><p>Check that you are signed in with the invited email address. Ask the organisation administrator for a fresh link if this invitation has expired or been revoked.</p><button className="secondary" onClick={()=>{window.history.replaceState({},document.title,window.location.pathname);window.location.reload()}}>Return to workspace</button></div>}
      {error&&<div className="form-error">{error}</div>}
      {notice&&<div className="form-success">{notice}</div>}
    </div>;
  }

  if(!organisationId)return <div className="team-workspace"><div className="reg-empty"><b>No organisation workspace found</b><p>To manage a team, first create an organisation or accept an invitation from an existing organisation.</p></div></div>;
  if(!isAdmin)return <div className="team-workspace"><div className="reg-heading"><div><h2>Team Management</h2><p>View organisation access and team membership.</p></div></div><div className="reg-empty"><b>Administrator access required</b><p>Your current role is {roleLabel(currentRole||"unknown")}. Ask your organisation administrator to manage team members and invitations.</p></div></div>;

  return <div className="team-workspace">
    <div className="reg-heading"><div><h2>Team Management</h2><p>Invite employees, assign organisation roles and manage access for {organisationName||"your organisation"}.</p></div><span className="reg-count">{memberCount} members · {pendingCount} pending invitations</span></div>
    <div className="reg-notice"><b>Organisation access</b><span>Each employee uses their own account. Invitations are restricted to the invited, email-confirmed address. An invitation link is valid for seven days and can be revoked by an administrator. Sharing an account is not permitted.</span></div>
    <section className="team-panel">
      <div className="team-panel-heading"><div><h3>Invite a team member</h3><p>Generate a secure invitation link to share with the employee.</p></div></div>
      <div className="team-invite-form">
        <label className="field"><span>Business email address *</span><input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="employee@company.com"/></label>
        <label className="field"><span>Organisation role *</span><select value={role} onChange={e=>setRole(e.target.value)}>{roleOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <button className="primary" disabled={busy||!email.trim()} onClick={createInvitation}>{busy?"Creating…":"Create invitation link"}</button>
      </div>
      <p className="team-help">This version creates a shareable link; it does not automatically send an email. Copy the link below and send it through your organisation's approved communication channel.</p>
      {inviteLink&&<div className="team-link-box"><label className="field"><span>Invitation link · expires in 7 days</span><input readOnly value={inviteLink}/></label><button className="secondary" onClick={copyLink}>Copy invitation link</button></div>}
    </section>
    <section className="team-panel">
      <div className="team-panel-heading"><div><h3>Organisation members</h3><p>Users who currently have access to this organisation.</p></div><button className="secondary" onClick={()=>void load()} disabled={loading}>{loading?"Refreshing…":"Refresh"}</button></div>
      {loading?<div className="team-loading">Loading organisation members…</div>:members.length===0?<div className="team-empty">No organisation members were returned.</div>:<div className="team-member-list">
        {members.map(member=><article className="team-member" key={member.member_user_id}>
          <div className="team-member-main"><div className="team-member-avatar">{(member.email||member.display_name||"U").slice(0,1).toUpperCase()}</div><div className="team-member-identity"><b>{member.display_name||member.email||"Organisation member"}</b><span>{member.email||member.member_user_id}</span><small>Joined {expiryText(member.joined_at)}</small></div></div>
          <div className="team-member-actions">
            {member.role==="platform_admin"||member.member_user_id===userId?<span className="team-role-fixed">{roleLabel(member.role)}</span>:
              <><select value={roleDrafts[member.member_user_id]||member.role} onChange={e=>setRoleDrafts(prev=>({...prev,[member.member_user_id]:e.target.value}))}>{roleOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><button className="secondary" disabled={busy||(roleDrafts[member.member_user_id]||member.role)===member.role} onClick={()=>saveRole(member)}>Save role</button></>}
            {member.member_user_id!==userId&&<button className="team-remove" disabled={busy} onClick={()=>setConfirmRemove(confirmRemove===member.member_user_id?null:member.member_user_id)}>{confirmRemove===member.member_user_id?"Cancel":"Remove access"}</button>}
          </div>
          {confirmRemove===member.member_user_id&&<div className="team-confirm"><span>Remove {member.email||"this user"} from this organisation? Their login account remains active, but they will lose access to this workspace.</span><button className="team-remove-confirm" disabled={busy} onClick={()=>removeMember(member)}>Confirm removal</button></div>}
        </article>)}
      </div>}
    </section>
    <section className="team-panel">
      <div className="team-panel-heading"><div><h3>Invitations</h3><p>Review pending, accepted, expired and revoked invitations.</p></div></div>
      {invitations.length===0?<div className="team-empty">No invitations have been created yet.</div>:<div className="team-invitation-list">
        {invitations.map(invite=><article className="team-invitation" key={invite.invitation_id}>
          <div><b>{invite.invited_email}</b><span>{roleLabel(invite.invited_role)}</span><small>Expires {expiryText(invite.expires_at)}</small></div>
          <div className="team-invitation-actions"><span className={`team-status ${invite.invitation_status}`}>{invite.invitation_status.replace(/_/g," ")}</span>{invite.invitation_status==="pending"&&<button className="team-remove" disabled={busy} onClick={()=>revokeInvite(invite)}>Revoke</button>}</div>
        </article>)}
      </div>}
    </section>
    {error&&<div className="form-error">{error}</div>}
    {notice&&<div className="form-success">{notice}</div>}
    <p className="reg-footnote">Organisation membership changes are performed through authenticated database functions and recorded in the organisation audit log. Removing membership does not delete the user's authentication account or data belonging to other organisations.</p>
  </div>;
}
