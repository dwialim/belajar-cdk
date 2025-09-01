import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
import * as iam from 'aws-cdk-lib/aws-iam';

interface EcsClusterStackProps extends cdk.StackProps {
    vpcId: string;
    instanceTypesAsg: string[];
}

export class EcsClusterStack extends cdk.Stack {
    constructor(scope: Construct, id: string, props: EcsClusterStackProps) {
        super(scope, id, props);

        // Ambil VPC existing
        const vpc = ec2.Vpc.fromLookup(this, 'VPC', {
            vpcId: props.vpcId,
        });

        // ECS Cluster
        const cluster = new ecs.Cluster(this, 'EcsCluster', {
            vpc,
            clusterName: `${id}-cluster`,
            enableFargateCapacityProviders: true,
        });

        // IAM Role untuk EC2 ECS
        const ecsInstanceRole = new iam.Role(this, 'EcsInstanceRole', {
            assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
        });
        ecsInstanceRole.addManagedPolicy(
            iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonEC2ContainerServiceforEC2Role')
        );

        // Security Group untuk ECS instances
        const ecsInstanceSG = new ec2.SecurityGroup(this, 'EcsInstanceSecurityGroup', {
            vpc,
            allowAllOutbound: true,
            description: 'Security Group untuk ECS instances',
        });
        ecsInstanceSG.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(22), 'Allow SSH access');
        // Capacity Provider: EC2 dengan beberapa instance type (dari ENV)
        const lt = new ec2.LaunchTemplate(this, 'EcsLaunchTemplate', {
            machineImage: ecs.EcsOptimizedImage.amazonLinux2(),
            role: ecsInstanceRole,
            securityGroup: ecsInstanceSG,
        });

        const asg = new autoscaling.AutoScalingGroup(this, 'EcsAsg', {
            vpc,
            vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
            minCapacity: 1,
            maxCapacity: 3,
            mixedInstancesPolicy: {
                launchTemplate: lt,
                launchTemplateOverrides: props.instanceTypesAsg.map(instanceType => ({
                    instanceType: new ec2.InstanceType(instanceType),
                })),
                instancesDistribution: {
                    // onDemandPercentageAboveBaseCapacity: 0, // semua Spot
                    onDemandBaseCapacity: 1, // minimal 1 On-Demand
                    spotAllocationStrategy: autoscaling.SpotAllocationStrategy.LOWEST_PRICE,
                },
            },
        });

        cluster.addAsgCapacityProvider(new ecs.AsgCapacityProvider(this, 'AsgProvider', {
            capacityProviderName: `${process.env.ENV}-ecs-provider`,
            autoScalingGroup: asg,
        }));

        new cdk.CfnOutput(this, 'ClusterName', {
            value: cluster.clusterName,
            exportName: `${this.stackName}-ClusterName`,
        });

        new cdk.CfnOutput(this, 'EcsInstanceSecurityGroupId', {
            value: ecsInstanceSG.securityGroupId,
            exportName: `${this.stackName}-EcsInstanceSecurityGroupId`,
        });
    }
}