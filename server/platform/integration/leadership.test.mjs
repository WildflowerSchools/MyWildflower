// Run after both migrations, before other fixtures, against the disposable rehearsal only.
import pg from "pg";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
if (process.env.DATABASE_URL !== "postgresql://postgres@127.0.0.1:56187/dbstage") throw Error("Run in rehearsal only");
process.env.MW_STAGING="1";
const {mayReviewWorkflow,mayActForSchool,mayActForWorkflow,personMayActForWorkflow}=await import("../../mywildflower/api/access.ts");
const {mySchools,myWorkflows,workflowFor}=await import("../../mywildflower/api/connector.ts");
const c = new pg.Client({connectionString:process.env.DATABASE_URL});
await c.connect();
const q = async (sql,args=[]) => (await c.query(sql,args)).rows;
const val = async (...args) => Object.values((await q(...args))[0])[0];
try {
 await q("BEGIN"); await q("SET LOCAL timezone='America/Chicago'");

 const school=await val("SELECT id FROM public.schools WHERE short_name='Sprout House (demo)'");
 const tl=await val("SELECT person_id FROM public.people_schools WHERE school_id=$1 AND role='TL'",[school]);
 const chair=await val("INSERT INTO public.people(first_name,last_name) VALUES('Chair','Example') RETURNING id");
 await q("INSERT INTO public.board_service(person_id,school_id,role,term_start) VALUES($1,$2,'Chair',current_date-10)",[chair,school]);
 await q("INSERT INTO board_boards(id,fg_school_id,name,creator_email) VALUES($1,$1,'School','director@example.org')",[school]);
 await q(`CREATE SCHEMA IF NOT EXISTS mywildflower;
 CREATE TABLE mywildflower.users(id int, person_id int,deleted_at date,email text);
 CREATE TABLE mywildflower.schools(id int,external_identifier text,fg_school_id uuid,deleted_at date,name text,workflow_id int);
 CREATE TABLE mywildflower.people(id int,fg_person_id uuid,deleted_at date);
 CREATE TABLE mywildflower.school_relationships(id int,school_id int,person_id int,deleted_at date,end_date date);
 CREATE TABLE mywildflower.taggings(tag_id int,taggable_id int,context text,taggable_type text,id int);
 CREATE TABLE mywildflower.addresses(id int,addressable_type text,addressable_id int,city text,state text,deleted_at date);
 CREATE TABLE mywildflower.workflow_instance_processes(id int,workflow_id int,external_identifier text,title text,position int,
   steps_count int,completed_steps_count int,completion_status text,dependency_cache int,suggested_start_date date,due_date date,
   completed_at date,deleted_at date);
 CREATE TABLE mywildflower.tags(id int,name text);
 CREATE TABLE mywildflower.ssj_team_members(ssj_team_id int,person_id int,status text,deleted_at date);
 CREATE TABLE mywildflower.ssj_teams(id int,temp_name text,workflow_id int,ops_guide_id int,regional_growth_lead_id int,deleted_at date);
 CREATE TABLE mywildflower.workflow_instance_workflows(id int,current_phase text,external_identifier text,school_id int,definition_id int,deleted_at date);
 CREATE TABLE mywildflower.workflow_definition_workflows(id int,name text,recurring boolean);
 INSERT INTO mywildflower.workflow_instance_workflows(id,external_identifier,school_id) VALUES (10,'journey',1),(11,'other',2);
 INSERT INTO mywildflower.ssj_teams(id,workflow_id) VALUES(5,10);
 INSERT INTO mywildflower.ssj_team_members VALUES(5,1,'active');
 INSERT INTO mywildflower.users VALUES(1,1),(2,2);
 INSERT INTO mywildflower.school_relationships VALUES(1,1,1);
 INSERT INTO mywildflower.tags VALUES(1,'Teacher Leader');
 INSERT INTO mywildflower.taggings VALUES(1,1,'roles','SchoolRelationship')`);
 await q("INSERT INTO mywildflower.people VALUES(1,$1),(2,$2)",[tl,chair]);
 await q("INSERT INTO mywildflower.schools VALUES(1,'demo',$1)",[school]);
 const guide=await val("INSERT INTO public.people(first_name,last_name) VALUES('Guide','Example') RETURNING id");
 await q("INSERT INTO mywildflower.users VALUES(3,3)");
 await q("INSERT INTO mywildflower.people VALUES(3,$1)",[guide]);
 const ids=[];
 for(let i=1;i<=3;i++){
  const email='member'+i+'@example.org';
  const uid=await val('INSERT INTO platform.users(email) VALUES($1) RETURNING id',[email]);
  ids.push(uid);
  await q("INSERT INTO platform_identities(provider,subject,user_id,email,email_verified) VALUES('email',$1,$2,$3,true)",[String(i),uid,email]);
  await q("INSERT INTO board_members(board_id,email,access,status) VALUES($1,$2,'edit','active')",[school,email]);
 }
 await q("UPDATE mywildflower.users SET email='member'||id||'@example.org'");
 await q("UPDATE platform_identities SET hosted_domain='wildflowerschools.org' WHERE user_id=$1",[ids[2]]);
 await q("INSERT INTO school_documents(school_key,title,google_file_id,created_by) VALUES('demo','Test','document001',$1),('unrelated','Other','document002',$1)",[ids[0]]);
 await q("INSERT INTO signature_requests(school_key,title,requested_by) VALUES('demo','Test',$1),('unrelated','Other',$1)",[ids[0]]);
 const login=async i=>val("SELECT set_config('app.user_id',$1,true)",[ids[i]]);
 const manages=()=>val("SELECT wf_facility_plan_tl('demo')");
 const vote=async (i,id)=>{await login(i);assert.ok(await val("SELECT wf_board_vote('resolution',$1,'yes')",[id]))};
 const adopt=id=>q("UPDATE board_resolutions SET status='adopted',adopted_on=current_date WHERE id=$1",[id]);
 const deny=async fn=>{await q('SAVEPOINT denied'); await assert.rejects(fn,{code:'23514'});await q('ROLLBACK TO denied')};
 await q(await readFile(new URL("leadership.sql",import.meta.url),"utf8"));
 await q(`CREATE ROLE journey_rehearsal NOLOGIN;
 GRANT USAGE ON SCHEMA mywildflower,school_access TO journey_rehearsal;
 GRANT SELECT ON ALL TABLES IN SCHEMA mywildflower TO journey_rehearsal;
 GRANT EXECUTE ON FUNCTION school_access.journey_role(bigint,bigint,bigint,boolean),
   school_access.journey_allowed(bigint,bigint,bigint,boolean) TO journey_rehearsal`);
 assert.equal(await val("SELECT has_table_privilege('journey_rehearsal','school_access.decisions','SELECT')"),false);
 assert.equal(await val("SELECT has_function_privilege('wf_app','school_access.journey_role(bigint,bigint,bigint,boolean)','EXECUTE')"),false);
 const journey=async (person,allowed,account=person,review=allowed)=>{
  await q("SAVEPOINT api");
  await q("SET LOCAL ROLE journey_rehearsal");
  await q("SET LOCAL search_path=mywildflower,platform,public");
  const opts={pool:c,frontendUrl:"https://example.org",isStaff:async()=>true};
  const user={id:account,person_id:person,is_admin:true};
  const me={userId:account,personId:person,isAdmin:true,isStaff:true};
  assert.equal(await mayReviewWorkflow(opts,user,10),review);
  assert.equal(await mayActForSchool(opts,user,1),allowed);
  assert.equal(await mayActForWorkflow(opts,user,10),allowed);
  if(account===person) assert.equal(await personMayActForWorkflow(opts,c,person,10),allowed);
  assert.equal(await mayActForWorkflow(opts,user,11),false);
  assert.deepEqual((await myWorkflows(opts,me)).map(w=>w.id),review?[10]:[]);
  const listing=await mySchools(opts,me);
  assert.deepEqual(listing.schools.map(s=>s.id),review?['demo']:[]);
  if(person===2 && review) assert.deepEqual(listing.schools[0].yourRoles,['Authorized board chair']);
  if(review) assert.equal((await workflowFor(opts,me,'journey')).id,10);
  else await assert.rejects(workflowFor(opts,me,'journey'),/No checklist/);
  await q("ROLLBACK TO api");
  await q("RELEASE api");
 };
 const documents=async (person,mode,recipients=[])=>{
  await q("SAVEPOINT files");
  await q("SET LOCAL ROLE wf_app");
  await login(person-1);
  assert.equal(await val("SELECT wf_document_access('demo')"),mode);
  assert.equal(await val("SELECT count(*)::int FROM school_documents"),mode?1:0);
  assert.equal(await val("SELECT count(*)::int FROM signature_requests"),mode?1:0);
  assert.deepEqual((await q("SELECT e FROM wf_school_team_emails('demo') e")).map(r=>r.e),recipients);
  assert.equal((await q("DELETE FROM school_documents WHERE school_key='demo' RETURNING id")).length,mode==='manage'?1:0);
  if(mode!=='manage'){
   await q("SAVEPOINT no_write");
   await assert.rejects(()=>q("INSERT INTO school_documents(school_key,title,google_file_id,created_by) VALUES('demo','Test','document003',wf_me())"),{code:'42501'});
   await q("ROLLBACK TO no_write");
  }
  await q("ROLLBACK TO files"); await q("RELEASE files");
 };
 const original=['member1@example.org'];
 await documents(1,'manage',original); await documents(2,null); await documents(3,null);
 // Simulate standalone staging without changing any real schema or known role data.
 await q("SAVEPOINT split");
 await q("ALTER SCHEMA school_access RENAME TO hidden_for_split_test");
 await q("SET LOCAL search_path=mywildflower,platform,public");
 const split={pool:c};
 assert.equal(await mayActForSchool(split,{id:1,person_id:1},1),true);
 assert.equal(await mayActForWorkflow(split,{id:2,person_id:2},10),false);
 assert.equal(await mayReviewWorkflow(split,{id:2,person_id:2,is_admin:true},10),true);
 await q("ROLLBACK TO split");
 await journey(1,true); await journey(2,false);
 for(const role of ['Startup Ops Guide','Finance Support']){
  const assignment=await val("INSERT INTO public.partner_school_support_assignments(person_id,school_id,type,start_date) VALUES($1,$2,$3,current_date-2) RETURNING id",[guide,school,role]);
  await journey(3,false);
  for(const action of ['allow','revoke']){
   await q('SET LOCAL ROLE wf_app'); await login(0);
   const [option]=await q("SELECT * FROM wf_support_choices('demo') WHERE assignment=$1",[assignment]);
   const choose=(key,revision)=>val("SELECT wf_support_decide($1,$2,$3,$4,$5,$6,$7)",[key,school,assignment,guide,role,revision,action]);
   assert.equal(await choose('other',option.revision),false);
   assert.equal(await choose('demo',option.revision),true);
   assert.equal(await choose('demo',option.revision),false);
   assert.equal(await val("SELECT wf_finance_access('demo')"),'manage');
   await login(2);
   assert.equal(await val("SELECT wf_finance_access('demo')"),action==='allow'?'review':null);
   assert.equal(await val("SELECT wf_finance_access('other')"),null);
   assert.deepEqual(await q("SELECT * FROM wf_support_choices('demo')"),[]);
   await q("RESET ROLE");
   await journey(3,false,3,action==='allow' && role==='Startup Ops Guide');
   await documents(3,action==='allow' && role==='Startup Ops Guide'?'review':null);
  }
 }
 await q('SET LOCAL ROLE wf_app');
 await login(1);
 assert.equal(await manages(),false);
 await login(0);
 assert.equal(await manages(),true);
 for(const kind of ['delegate','remove']){
  const id=await val("SELECT wf_propose_leadership($1,appointment,person,action) FROM wf_leadership_options($1) WHERE action=$2",[school,kind]);
  await deny(()=>q("SELECT wf_propose_leadership($1,gen_random_uuid(),$2,$3)",[school,chair,kind]));
  await deny(()=>q("UPDATE board_resolutions SET title='Changed' WHERE id=$1",[id]));
  await deny(()=>q("UPDATE board_resolutions SET status='adopted',adopted_on=current_date,votes_yes=3 WHERE id=$1",[id]));
  await q("SAVEPOINT failed_vote");
  await q("UPDATE board_resolutions SET status='failed' WHERE id=$1",[id]);
  await login(1); assert.equal(await manages(),kind==='remove');
  await login(0); assert.equal(await manages(),true);
  await q("ROLLBACK TO failed_vote");
  await vote(2,id); await deny(()=>adopt(id)); await vote(1,id); await adopt(id);
  await login(1); assert.equal(await manages(),true);
  await login(0); assert.equal(await manages(),kind==='delegate');
  await journey(1,kind==='delegate'); await journey(2,true); await journey(2,false,1);
  await documents(1,kind==='delegate'?'manage':null,kind==='delegate'?original:[]);
  await documents(2,'manage',kind==='delegate'?original:[]);
  if(kind==='delegate') {
   await q('SAVEPOINT temporary');
   await q("UPDATE board_resolutions SET status='rescinded' WHERE id=$1",[id]);
   await login(1);assert.equal(await manages(),false);await journey(2,false);await documents(2,null);await q('ROLLBACK TO temporary');
  }
 }
 await q("RESET ROLE");
 await q('SET LOCAL ROLE wf_app'); await login(0);
 assert.deepEqual(await q("SELECT * FROM wf_support_choices('demo')"),[]);
 await login(1);
 const [choice]=await q("SELECT * FROM wf_support_choices('demo') WHERE role='Startup Ops Guide'");
 assert.equal(await val("SELECT wf_support_decide('demo',$1,$2,$3,$4,$5,'allow')",[school,choice.assignment,guide,choice.role,choice.revision]),true);
 await q("RESET ROLE");
 assert.equal(await val("SELECT count(*)::int FROM school_access.decisions WHERE actor=$1 AND authority='Chair' AND chair_resolution_id IS NOT NULL",[chair]),1);
 assert.equal(await val("SELECT count(*)::int FROM public.people_schools WHERE person_id=$1 AND role='TL' AND school_id<>$2 AND ended_on IS NULL",[tl,school]),1);
 assert.equal(await val("SELECT count(*)::int FROM public.people_schools WHERE person_id=$1",[chair]),0);
 await q("UPDATE public.board_service SET actual_service_end=current_date-1 WHERE person_id=$1",[chair]);
 await login(1);assert.equal(await manages(),false);
 await journey(2,false);
 await documents(2,null);
 console.log("Leadership, journeys, documents, agreements and recipients passed");
} finally {await c.query("ROLLBACK"); await c.end()}
