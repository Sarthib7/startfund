import {fileURLToPath} from "node:url";

export function localDatabasePath(value){
 if(!value||value===":memory:")return value;
 if(/^[a-z]:[\\/]/i.test(value))return value;
 const url=URL.parse(value);
 if(url){
  if(url.protocol==="file:"&&!url.hostname&&!url.search&&!url.hash){
   const path=fileURLToPath(url);
   if(!/^[\\/]{2}/.test(path))return path;
  }
 }else if(!/^[\\/]{2}/.test(value))return value;
 throw new Error("RADAR_DB_PATH must be a local SQLite path or file URL.");
}

export function assertLocalTestDatabase(){
 const url=process.env.TURSO_DATABASE_URL;
 if(url&&url!==":memory:"){
  const file=URL.parse(url);
  if(file?.protocol!=="file:")throw new Error("Tests refuse non-local TURSO_DATABASE_URL. Unset it before running tests.");
  try{localDatabasePath(url);}
  catch{throw new Error("Tests refuse non-local TURSO_DATABASE_URL. Unset it before running tests.");}
 }
 localDatabasePath(process.env.RADAR_DB_PATH);
}

let operatorMode;
export function configureOperatorDatabase(args=process.argv.slice(2)){
 const production=args.includes("--production")||args.includes("--write-shared");
 if(production&&isTest())throw new Error("Tests cannot opt in to a shared database.");
 if(!production)localDatabasePath(process.env.RADAR_DB_PATH);
 operatorMode=production;
 return operatorMode;
}

const isTest=()=>Boolean(process.env.NODE_TEST_CONTEXT)||process.env.NODE_ENV==="test";
export function sharedDatabaseEnabled(){
 if(isTest()){
  assertLocalTestDatabase();
  return false;
 }
 return operatorMode??(process.env.RADAR_DB_LOCAL!=="1"&&Boolean(
  process.env.TURSO_DATABASE_URL||process.env.TURSO_AUTH_TOKEN||process.env.VERCEL==="1"||process.env.NODE_ENV==="production"
 ));
}
