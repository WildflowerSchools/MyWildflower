// Run after both migrations, before other fixtures, against the disposable rehearsal only.
import pg from "pg";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
if (process.env.DATABASE_URL !== "postgresql://postgres@127.0.0.1:56187/dbstage") throw Error("Run in rehearsal only");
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
 CREATE TABLE mywildflower.users(id int, person_id int,deleted_at date);
 CREATE TABLE mywildflower.schools(id int,external_identifier text,fg_school_id uuid,deleted_at date,name text,workflow_id int);
 CREATE TABLE mywildflower.people(id int,fg_person_id uuid,deleted_at date);
 CREATE TABLE mywildflower.school_relationships(id int,school_id int,person_id int,deleted_at date,end_date date);
 CREATE TABLE mywildflower.taggings(tag_id int,taggable_id int,context text,taggable_type text);
 CREATE TABLE mywildflower.tags(id int,name text);
 CREATE TABLE mywildflower.ssj_teams(workflow_id int,ops_guide_id int,regional_growth_lead_id int,deleted_at date);
 CREATE TABLE mywildflower.workflow_instance_workflows(id int,external_identifier text,school_id int,definition_id int,deleted_at date);
 CREATE TABLE mywildflower.workflow_definition_workflows(id int,recurring boolean);
 INSERT INTO mywildflower.users VALUES(1,1),(2,2);
 INSERT INTO mywildflower.school_relationships VALUES(1,1,1);
 INSERT INTO mywildflower.tags VALUES(1,'Teacher Leader');
 INSERT INTO mywildflower.taggings VALUES(1,1,'roles','SchoolRelationship')`);
 await q("INSERT INTO mywildflower.people VALUES(1,$1),(2,$2)",[tl,chair]);
 await q("INSERT INTO mywildflower.schools VALUES(1,'demo',$1)",[school]);
 const ids=[];
 for(let i=1;i<=3;i++){
  const email='member'+i+'@example.org';
  const uid=await val('INSERT INTO platform.users(email) VALUES($1) RETURNING id',[email]);
  ids.push(uid);
  await q("INSERT INTO platform_identities(provider,subject,user_id,email,email_verified) VALUES('email',$1,$2,$3,true)",[String(i),uid,email]);
  await q("INSERT INTO board_members(board_id,email,access,status) VALUES($1,$2,'edit','active')",[school,email]);
 }
 const login=async i=>val("SELECT set_config('app.user_id',$1,true)",[ids[i]]);
 const manages=()=>val("SELECT wf_facility_plan_tl('demo')");
 const vote=async (i,id)=>{await login(i);assert.ok(await val("SELECT wf_board_vote('resolution',$1,'yes')",[id]))};
 const adopt=id=>q("UPDATE board_resolutions SET status='adopted',adopted_on=current_date WHERE id=$1",[id]);
 const deny=async fn=>{await q('SAVEPOINT denied'); await assert.rejects(fn,{code:'23514'});await q('ROLLBACK TO denied')};
 await q(await readFile(new URL("leadership.sql",import.meta.url),"utf8"));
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
  if(kind==='delegate') {
   await q('SAVEPOINT temporary');
   await q("UPDATE board_resolutions SET status='rescinded' WHERE id=$1",[id]);
   await login(1);assert.equal(await manages(),false);await q('ROLLBACK TO temporary');
  }
 }
 await q("RESET ROLE");
 assert.equal(await val("SELECT count(*)::int FROM public.people_schools WHERE person_id=$1 AND role='TL' AND school_id<>$2 AND ended_on IS NULL",[tl,school]),1);
 assert.equal(await val("SELECT count(*)::int FROM public.people_schools WHERE person_id=$1",[chair]),0);
 await q("UPDATE public.board_service SET actual_service_end=current_date-1 WHERE person_id=$1",[chair]);
 await login(1);assert.equal(await manages(),false);
 console.log("Leadership handoff passed");
} finally {await c.query("ROLLBACK"); await c.end()}
