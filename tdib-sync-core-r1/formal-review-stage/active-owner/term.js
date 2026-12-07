// The form's academic term is a display label, not a document-path component.
export async function academicTermTag(value){
 if(typeof value!=='string'||value.trim()===''||value.length>240)throw Error('missing academic term');
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('hk-school-term-v1\u0000'+value));
 return 'term-'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
