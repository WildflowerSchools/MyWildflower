// Manual staging copy of the published library: resources, where they sit on the map, and the kinds of material.
// No accounts, drafts, questions, searches, ratings, version history or settings, and no names of who edited what.
// Run without --install to see the counts. The other side takes one copy; the same copy again changes nothing.
import pg from "pg";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import {pathToFileURL} from "node:url";
import {isStaging,stagingFieldGuideTarget} from "../server/staging";
import {fieldGuide} from "../server/platform/fieldguide";

const digest=(input:string|Buffer)=>createHash("sha256").update(input).digest("hex");
const published="i.status='published' AND i.removed_at IS NULL";
/** Each table, what is left out of it, and which rows go. In the order they are put in. */
const tables:[table:string,leaveOut:string[],where?:string][]=[
  ["jobs",[]],["subjobs",[]],["taxonomy_retirements",["retired_by"]],
  ["items",["fts","author_user_id","contribution_note","decline_note"],published],
  ["item_meta",["reviewed_by","steward_user_id"],`EXISTS(SELECT FROM wisdom.items i WHERE i.id=t.item_id AND ${published})`],
  ["placements",[],`EXISTS(SELECT FROM wisdom.items i WHERE i.id=t.item_id AND ${published})`],
  ["placement_seeds",[]],
  ["material_types",["updated_by"]],["material_type_versions",["created_by"]],
  ["type_resources",[],`EXISTS(SELECT FROM wisdom.items i WHERE i.id=t.item_id AND ${published})`],
  ["type_resource_seeds",[]],["base_prompt_versions",["created_by"]],
];
export type Packet={table:string;rows:number;bytes:Buffer};

/** The library in compressed parts, each small enough to send in one request. */
export async function library(client:pg.Client,size=1_200_000):Promise<Packet[]>{
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try{
    const packets:Packet[]=[];
    for(const [table,leaveOut,where] of tables){
      const alias=table==="items"?"i":"t";
      let after="";
      for(;;){
        // By place in the table, so a very long library is never held in memory at once.
        const {rows}=await client.query(`SELECT ${alias}.ctid::text AS at,to_jsonb(${alias})-$1::text[] AS row FROM wisdom.${table} ${alias}
          WHERE ${where??"true"} ${after?`AND ${alias}.ctid>'${after}'::tid`:""} ORDER BY ${alias}.ctid LIMIT 200`,[leaveOut]);
        if(!rows.length)break;
        after=rows.at(-1).at;
        const pack=(some:unknown[]):void=>{
          const bytes=gzipSync(JSON.stringify({table,rows:some}));
          if(bytes.length<=size){packets.push({table,rows:some.length,bytes});return;}
          if(some.length===1)throw Error("One resource is too large to send");
          const half=Math.ceil(some.length/2);
          pack(some.slice(0,half));pack(some.slice(half));
        };
        pack(rows.map(r=>r.row));
      }
    }
    return packets;
  }finally{await client.query("ROLLBACK");}
}
export const digestOf=(packets:Packet[])=>digest(packets.map(p=>digest(p.bytes)).join(""));

async function main(){
  const target=stagingFieldGuideTarget();
  if(!isStaging()||!process.env.DATABASE_URL||!target?.instanceId||target.origin!=="https://field-guide-staging.replit.app"||
    !process.env.FIELD_GUIDE_REPLIT_ACCESS_TOKEN||process.env.REPL_ID!=="4ad39e07-f551-49f5-90e8-e3b9bb40a231"||process.env.WFTLS_MYWILDFLOWER_API_TOKEN)
    throw Error("Staging only");
  const db=new pg.Client({connectionString:process.env.DATABASE_URL});
  await db.connect();
  const packets=await library(db).finally(()=>db.end());
  for(const [table] of tables)console.log(table,packets.filter(p=>p.table===table).reduce((n,p)=>n+p.rows,0));
  const total=packets.length,hash=digestOf(packets),resources=packets.filter(p=>p.table==="items").reduce((n,p)=>n+p.rows,0);
  console.log("parts",total,"bytes",packets.reduce((n,p)=>n+p.bytes.length,0));
  if(process.argv[2]!=="--install")return;
  for(const [part,{bytes}] of packets.entries()){
    const body={part,total,hash,chunk:bytes.toString("base64")};
    let r=await fieldGuide("POST","/staging/wisdom",{body}).catch(e=>{if(part<total-1)throw e;return null;});
    // The last part puts everything in place, which can outlast one request. Asking again waits for it, and repeats nothing.
    for(let again=0;!r&&again<8;again++){
      await new Promise(done=>setTimeout(done,5000));
      r=await fieldGuide("POST","/staging/wisdom",{body}).catch(e=>{if(again===7)throw e;return null;});
    }
    if(r.installed===resources){console.log("Copied",resources,"resources");return;}
    if(r.accepted!==part||part===total-1)throw Error("Incomplete copy");
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error("Library copy stopped.",Number(e?.status)||"Check the staging settings.",/^[A-Za-z0-9_]{1,50}$/.test(e?.code)?e.code:"");process.exitCode=1;});
