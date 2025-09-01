import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as ec2 from 'aws-cdk-lib/aws-ec2';

interface FargateSpotServiceStackProps extends cdk.StackProps {
    vpcId: string;
    capacityProviderName: string;
    albStackName: string;
    ecsStackName: string;
}

export class FargateSpotServiceStack extends cdk.Stack {
    constructor(scope: Construct, id: string, props: FargateSpotServiceStackProps) {
        super(scope, id, props);

        const vpc = ec2.Vpc.fromLookup(this, 'VPC', {
            vpcId: props.vpcId,
        });

        const cluster = ecs.Cluster.fromClusterAttributes(this, 'Cluster', {
            clusterName: cdk.Fn.importValue(`${props.ecsStackName}-ClusterName`),
            vpc,
        });

        const taskDefinition = new ecs.FargateTaskDefinition(this, 'TaskDef', {
            memoryLimitMiB: 512,
            cpu: 256,
        });

        taskDefinition.addContainer('nginx', {
            image: ecs.ContainerImage.fromRegistry('nginx'),
            memoryLimitMiB: 512,
            portMappings: [{ containerPort: 80 }],
        });

        // Security Group untuk ECS instances
        const ecsServiceSG = new ec2.SecurityGroup(this, 'EcsServiceSecurityGroup', {
            vpc,
            allowAllOutbound: true,
            description: 'Security Group untuk ECS service',
        });
        ecsServiceSG.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), 'Allow HTTP from ALB');

        const service = new ecs.FargateService(this, 'Service', {
            cluster,
            taskDefinition,
            capacityProviderStrategies: [{
                capacityProvider: props.capacityProviderName,
                weight: 1,
            }],
            vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
            securityGroups: [ecsServiceSG],
            desiredCount: 1,
        });

        // Autoscaling configuration
        const scaling = service.autoScaleTaskCount({
            minCapacity: 1,
            maxCapacity: 10,
        });

        scaling.scaleOnCpuUtilization('CpuScaling', {
            targetUtilizationPercent: 70,
            scaleInCooldown: cdk.Duration.minutes(5),
            scaleOutCooldown: cdk.Duration.minutes(2),
        });

        scaling.scaleOnMemoryUtilization('MemoryScaling', {
            targetUtilizationPercent: 80,
        });

        const targetGroup = new elbv2.ApplicationTargetGroup(this, 'TargetGroup', {
            vpc,
            port: 80,
            targets: [service],
        });

        const httpsListenerArn = cdk.Fn.importValue(`${props.albStackName}-HttpsListenerArn`);
        const albSecurityGroupId = cdk.Fn.importValue(`${props.albStackName}-ALBSecurityGroupId`);
        const httpsListener = elbv2.ApplicationListener.fromApplicationListenerAttributes(this, 'HttpsListener', {
            listenerArn: httpsListenerArn,
            securityGroup: ec2.SecurityGroup.fromSecurityGroupId(this, 'ALBSecurityGroup', albSecurityGroupId),
        });

        httpsListener.addTargetGroups('EcsServiceTargets', {
            targetGroups: [targetGroup],
            conditions: [elbv2.ListenerCondition.hostHeaders(['fargate-spot.casa5.my.id'])],
            priority: 100,
        });
    }
}