import {it,expect,vi,afterEach} from 'vitest';
import {matchesOwner,verifyOwner,directory} from './owner';
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});
const email=process.env.ADMIN_EMAIL;
const token:any={uid:'A',email,email_verified:true,admin:true,ownerEpoch:1000,firebase:{sign_in_second_factor:'totp',sign_in_provider:'google.com'}};
const account:any={uid:'A',email,emailVerified:true,disabled:false,customClaims:{admin:true,ownerEpoch:1000},tokensValidAfterTime:new Date(1000).toUTCString(),multiFactor:{enrolledFactors:[{factorId:'totp'}]}};
it('requires the deployment identity and an exact UID',()=>{
  vi.stubEnv('ADMIN_UID','');
  expect(matchesOwner(token,account)).toBe(false);
  vi.stubEnv('ADMIN_UID','A');
  vi.stubEnv('ADMIN_EMAIL','wrong@example.invalid');
  expect(matchesOwner(token,account)).toBe(false);
});
it.runIf(!!email)('accepts only a live verified owner after Firebase MFA',()=>{
  vi.stubEnv('ADMIN_UID','A');
  expect(matchesOwner(token,account)).toBe(true);
  for(const change of [{admin:false},{uid:'B'},{email:'changed'},{email_verified:false},{firebase:{}},{ownerEpoch:0}])
    expect(matchesOwner({...token,...change},account)).toBe(false);
  for(const change of [{disabled:true},{uid:'B'},{email:'changed'},{emailVerified:false},{customClaims:{}},{multiFactor:null},{tokensValidAfterTime:new Date(2000).toUTCString()}])
    expect(matchesOwner(token,{...account,...change})).toBe(false);
});
it('requires Firebase revocation checking and denies outages',async()=>{
  const verify=vi.spyOn(directory(),'verifyIdToken').mockRejectedValue(Error());
  expect(await verifyOwner('invalid')).toBe(false);
  expect(verify).toHaveBeenCalledWith('invalid',true);
});
