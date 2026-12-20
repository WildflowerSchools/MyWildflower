// Manual staging snapshot. No raw user rows, files, access tokens or analytics.
import pg from "pg";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import {pathToFileURL} from "node:url";
import {isStaging,stagingFieldGuideTarget,mayUseStaging} from "../server/staging";
import {fieldGuide} from "../server/platform/fieldguide";

const digest=(input:string|Buffer)=>createHash("sha256").update(input).digest("hex");
export async function snapshot(client:pg.Client,reader:string){
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try{
    await client.query("SET LOCAL search_path=pg_catalog,mywildflower");
    const query=async(sql:string,args:unknown[]=[])=>(await client.query(sql,args)).rows;
    const items=await query(`SELECT 'wisdom' kind,i.id::text id,coalesce(m.display_title,i.title) title,
      concat_ws(' · ',coalesce(m.display_author,i.author_name),i.content_type,i.language,array_to_string(i.regions,', ')) detail,
      coalesce(m.display_description,i.description,i.summary,'') summary,
      CASE WHEN i.link_only THEN '' ELSE coalesce(nullif(i.body_text,''),i.body_markdown,'') END content,
      CASE WHEN i.removed_at IS NOT NULL OR i.status IS DISTINCT FROM 'published' THEN 'offline'
      WHEN m.hidden THEN 'staff' ELSE 'network' END audience
      FROM wisdom.items i LEFT JOIN wisdom.item_meta m ON m.item_id=i.id ORDER BY i.id`);
    const directory=[];
    for(const school of [true,false]){
      const type=school?"School":"Person";
      directory.push(...await query(`SELECT '${type.toLowerCase()}' kind,p.id::text id,
        ${school?"coalesce(p.name,'')":"concat_ws(' ',p.first_name,p.last_name)"} title,
        concat_ws(' · ',nullif(concat_ws(', ',a.city,a.state),''),
         (SELECT string_agg(DISTINCT t.name,', ' ORDER BY t.name) FROM taggings tg JOIN tags t ON t.id=tg.tag_id
          WHERE tg.taggable_type='${type}' AND tg.taggable_id=p.id AND tg.context IN
           (${school?"'ages_served'":"'roles','languages','montessori_certified_levels'"})),
         ${school?"p.charter_string":"p.primary_language"}) detail,
        ${school?"coalesce(p.about,'')":`coalesce((SELECT string_agg(DISTINCT s.name,', ' ORDER BY s.name)
          FROM school_relationships r JOIN schools s ON s.id=r.school_id WHERE r.person_id=p.id
          AND r.deleted_at IS NULL AND r.start_date<=current_date AND (r.end_date IS NULL OR r.end_date>current_date)
          AND s.directory_visible AND s.deleted_at IS NULL),'')`} summary,
        ${school?"concat_ws(E'\\n',p.website,p.email)":"coalesce(p.email,'')"} content,'network' audience
        FROM ${school?"schools":"people"} p LEFT JOIN LATERAL (SELECT city,state FROM addresses
         WHERE addressable_type='${type}' AND addressable_id=p.id AND deleted_at IS NULL ORDER BY id LIMIT 1) a ON true
        WHERE p.deleted_at IS NULL AND ${school?"p.directory_visible":"p.active"} IS TRUE ORDER BY p.id`));
    }
    const personal=await query(`SELECT 'draft' kind,s.id::text id,coalesce(s.title,'Untitled draft') title,
      'Private draft' detail,'' summary,s.draft_text content,'owner' audience, lower(trim(u.email)) owner
      FROM wisdom.submissions s JOIN wisdom.users u ON s.user_id=u.id
      UNION ALL SELECT 'material',m.id::text,m.title,'Private material','',m.text,'owner',lower(trim(u.email))
      FROM wisdom.user_materials m JOIN wisdom.users u ON m.user_id=u.id ORDER BY kind,id`);
    for(const r of personal)r.owner=digest(r.owner);
    const accounts=await query(`SELECT lower(trim(email)) email,is_admin FROM mywildflower.users WHERE deleted_at IS NULL AND email IS NOT NULL`);
    const matches=accounts.filter(a=>digest(a.email)===reader && mayUseStaging({email:a.email,isAdmin:a.is_admin}));
    if(matches.length!==1)throw Error("Staging reader mismatch");
    return {reader,staff:matches[0].is_admin===true,rows:[...items,...directory,...personal]};
  }finally{await client.query("ROLLBACK");}
}

async function main(){
  const target=stagingFieldGuideTarget();
  if(!isStaging()||!process.env.DATABASE_URL||!target?.instanceId||target.origin!=="https://field-guide-staging.replit.app"||
    !process.env.FIELD_GUIDE_REPLIT_ACCESS_TOKEN||process.env.REPL_ID!=="4ad39e07-f551-49f5-90e8-e3b9bb40a231"||process.env.WFTLS_MYWILDFLOWER_API_TOKEN)
    throw Error("Staging only");
  const {reader}=await fieldGuide("GET","/staging/network-reader");
  if(!/^[0-9a-f]{64}$/.test(reader))throw Error("No staging reader");
  const db=new pg.Client({connectionString:process.env.DATABASE_URL});
  await db.connect();
  const data=await snapshot(db,reader).finally(()=>db.end());
  const bytes=gzipSync(JSON.stringify(data)), hash=digest(bytes);
  const size=800000,total=Math.ceil(bytes.length/size);
  for(const k of ["wisdom","school","person","draft","material"])console.log(k,data.rows.filter(r=>r.kind===k).length);
  if(process.argv[2]!=="--install")return;
  for(let part=0;part<total;part++){
    const chunk=bytes.subarray(part*size,(part+1)*size).toString("base64");
    const r=await fieldGuide("POST","/staging/network",{body:{part,total,hash,chunk}});
    if(r.installed===data.rows.length){console.log("Verified snapshot",r.installed,"accessible",r.visible);return;}
    if(r.accepted!==part||part===total-1)throw Error("Incomplete snapshot");
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error("Network transfer stopped.",Number(e?.status)||"Check staging reader and setup.",/^[A-Za-z0-9_]{1,50}$/.test(e.code)?e.code:"");process.exitCode=1;});
