// Run manually in the existing MyWildflower staging workspace. No production path.
// Only template definitions and their resource links. Instance data is used solely
// to choose the same published versions as the demo service.
import pg from "pg";
import {isStaging,stagingFieldGuideTarget} from "../server/staging";
import {fieldGuide} from "../server/platform/fieldguide";
import {pathToFileURL} from "node:url";

export async function templates(client:pg.Client) {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await client.query("SET LOCAL search_path=mywildflower,pg_catalog");
    const query=async(sql:string,values:unknown[]=[])=>(await client.query(sql,values)).rows;
    const result=[];
    for (const recurring of [false,true]) {
      const [template]=await query(`SELECT d.id FROM workflow_definition_workflows d
        WHERE d.deleted_at IS NULL AND coalesce(d.recurring,false)=$1 AND d.published_at IS NOT NULL
          AND NOT EXISTS (SELECT FROM workflow_definition_workflows n WHERE n.previous_version_id=d.id AND n.deleted_at IS NULL)
          AND EXISTS (SELECT FROM workflow_instance_workflows w WHERE w.definition_id=d.id AND w.deleted_at IS NULL)
        ORDER BY (SELECT count(*) FROM workflow_instance_workflows w WHERE w.definition_id=d.id AND w.deleted_at IS NULL) DESC,d.id LIMIT 1`,[recurring]);
      if(!template)throw Error("Missing published definition");
      const processes=await query(`SELECT p.id::int, sp.position::int,p.title,p.description,p.title_es,p.description_es,
        p.recurring,p.duration,p.due_months,
        (SELECT t.name FROM taggings tg JOIN tags t ON t.id=tg.tag_id WHERE tg.taggable_type='Workflow::Definition::Process'
           AND tg.taggable_id=p.id AND tg.context='phase' ORDER BY tg.id LIMIT 1) AS phase,
        ARRAY(SELECT t.name FROM taggings tg JOIN tags t ON t.id=tg.tag_id WHERE tg.taggable_type='Workflow::Definition::Process'
           AND tg.taggable_id=p.id AND tg.context='categories' ORDER BY tg.id) AS categories
        FROM workflow_definition_selected_processes sp JOIN workflow_definition_processes p ON p.id=sp.process_id
        WHERE sp.workflow_id=$1 AND sp.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY sp.id`,[template.id]);
      const steps=await query(`SELECT id::int,process_id::int,title,description,title_es,description_es,kind,completion_type,
        min_worktime,max_worktime,decision_question,decision_question_es,position::int
        FROM workflow_definition_steps WHERE process_id=ANY($1) AND deleted_at IS NULL ORDER BY id`,[processes.map(p=>p.id)]);
      const ids=steps.map(s=>s.id);
      const options=await query(`SELECT decision_id::int,description,description_es FROM workflow_decision_options
        WHERE decision_id=ANY($1) ORDER BY created_at,id`,[ids]);
      const documents=await query(`SELECT documentable_id::int,title,title_es,link FROM documents
        WHERE documentable_type='Workflow::Definition::Step' AND documentable_id=ANY($1) ORDER BY id`,[ids]);
      const dependencies=await query(`SELECT workable_id::int,prerequisite_workable_id::int FROM workflow_definition_dependencies
        WHERE workflow_id=$1 AND deleted_at IS NULL ORDER BY id`,[template.id]);
      result.push({recurring,processes,steps,options,documents,dependencies});
    }
    return result;
  }finally{await client.query("ROLLBACK");}
}

async function main(){
  const target=stagingFieldGuideTarget();
  if(!isStaging()||!process.env.DATABASE_URL||!target?.instanceId||target.origin!=="https://field-guide-staging.replit.app"||
    !process.env.FIELD_GUIDE_REPLIT_ACCESS_TOKEN||process.env.REPL_ID!=="4ad39e07-f551-49f5-90e8-e3b9bb40a231"||process.env.WFTLS_MYWILDFLOWER_API_TOKEN)
    throw Error("Staging only");
  const db=new pg.Client({connectionString:process.env.DATABASE_URL});
  await db.connect();
  const body=await templates(db).finally(()=>db.end());
  for(const [i,t] of body.entries()){
    if(t.processes.length!==[55,84][i]||t.steps.length!==[215,204][i]||t.documents.length!==[201,41][i])throw Error("Check template selection");
    console.log(i?"Checklist":"Startup",t.processes.length,t.steps.length,t.options.length,t.documents.length,t.dependencies.length);
  }
  if(process.argv[2]!=="--install")return;
  const response=await fieldGuide("POST","/staging/workflows",{body});
  console.log("Templates accepted:",response.installed===true,"existing:",response.existing===true);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error("Template transfer stopped.",Number(e?.status)||"Check staging setup.");process.exitCode=1;});
