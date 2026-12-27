import Link from "next/link";

export default function FunderNotFound(){
 return <div className="panel ws-empty"><h1>We don’t know this funder</h1>
  <p>The link may be old or mistyped. You can look for the funder in Browse.</p>
  <Link className="primary" href="/catalog">Browse funding</Link></div>;
}
