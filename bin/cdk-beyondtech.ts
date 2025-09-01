#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { AlbStack } from '../lib/alb-stack';
import { EcsClusterStack } from '../lib/ecs-cluster-stack';
import { FargateSpotServiceStack } from '../lib/fargate-spot-service-stack';
import { Ec2SpotServiceStack } from '../lib/ec2-spot-service-stack';

const app = new cdk.App();

// ENV (default "dev")
const envName = process.env.ENV || "dev";

// Ambil VPC ID & ACM ARN langsung dari env
const vpcId = process.env[`${envName.toUpperCase()}_VPC_ID`];
const acmArn = process.env[`${envName.toUpperCase()}_ACM_CERT_ARN`];
const instanceTypesAsgRaw = process.env[`${envName.toUpperCase()}_INSTANCE_TYPES_ASG`] || "";
const domainName = process.env[`${envName.toUpperCase()}_DOMAIN_NAME`];

// Validasi
if (!vpcId) throw new Error(`VPC ID untuk ${envName} belum di-set`);
if (!acmArn) throw new Error(`ACM ARN untuk ${envName} belum di-set`);
if (!domainName) throw new Error(`DomainName ARN untuk ${envName} belum di-set`);
if (!instanceTypesAsgRaw) throw new Error(`INSTANCE TYPES untuk ${envName} belum di-set`);

const instanceTypesAsg = instanceTypesAsgRaw.split(",").map(i => i.trim());

const stackNameAlb = `${envName}-AlbStack`;
const stackNameEcs = `${envName}-EcsClusterStack`;

// ALB Stack (pakai VPC existing)
const albStack = new AlbStack(app, stackNameAlb, {
  stackName: stackNameAlb,
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
  vpcId,
  acmArn,
});

// ECS Cluster Stack (pakai VPC dari ALB stack)
const ecsClusterStack = new EcsClusterStack(app, stackNameEcs, {
  stackName: stackNameEcs,
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
  vpcId,
  instanceTypesAsg,
});

// Fargate Spot Service
const fargateSpotServiceStack = new FargateSpotServiceStack(app, `${envName}-FargateSpotService`, {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
  vpcId,
  capacityProviderName: 'FARGATE_SPOT',
  albStackName: stackNameAlb,
  ecsStackName: stackNameEcs,
});
fargateSpotServiceStack.addDependency(ecsClusterStack);
fargateSpotServiceStack.addDependency(albStack);

// EC2 Spot Service
const ec2SpotServiceStack = new Ec2SpotServiceStack(app, `${envName}-Ec2SpotService`, {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
  vpcId,
  capacityProviderName: `${envName}-ecs-provider`,
  albStackName: stackNameAlb,
  ecsStackName: stackNameEcs,
  domainName,
});
ec2SpotServiceStack.addDependency(ecsClusterStack);
ec2SpotServiceStack.addDependency(albStack);