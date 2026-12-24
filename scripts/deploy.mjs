// Deploys the factory. On BSC testnet it uses the confidential USDC that Zama runs there.
import { accounts, artifact, chain, CUSDC, deploy, isLocal, link, saveDeployment, USDC } from './lib.mjs';

const { deployer } = accounts();
console.log(`chain ${chain.id}, deployer ${deployer.address}`);
const step = async (label, art, args) => {
  const r = await deploy(deployer, art, args);
  console.log(label.padEnd(16), r.contractAddress, `gas ${r.gasUsed}`, link(r.transactionHash));
  return r;
};
let usdc = USDC;
let cusdc = CUSDC;
if (isLocal) {
  usdc = (await step('MockUSDC', artifact('mocks/MockUSDC', 'MockUSDC'))).contractAddress;
  cusdc = (await step('cUSDC', artifact('mocks/ConfidentialWrapper', 'ConfidentialWrapper'), [usdc])).contractAddress;
}
const factory = await step('PasshatFactory', artifact('PasshatFactory'), [cusdc]);
saveDeployment({ usdc, cusdc, factory: factory.contractAddress, fromBlock: Number(factory.blockNumber), demoFund: undefined });
console.log('saved to web/src/deployments.json');
process.exit(0);
