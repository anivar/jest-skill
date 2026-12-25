// Packages that an example uses and the harness does not install, with the signatures the examples use.
declare module "jsonwebtoken" {
  export function verify(token: string, key: string): unknown;
}
