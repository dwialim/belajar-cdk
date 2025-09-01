import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as certificatemanager from 'aws-cdk-lib/aws-certificatemanager';

interface AlbStackProps extends cdk.StackProps {
    vpcId: string;
    acmArn: string;
}

export class AlbStack extends cdk.Stack {
    constructor(scope: Construct, id: string, props: AlbStackProps) {
        super(scope, id, props);

        // Import VPC dari ENV
        const vpc = ec2.Vpc.fromLookup(this, 'VPC', {
            vpcId: props.vpcId,
        });

        // Buat Security Group untuk ALB
        const albSG = new ec2.SecurityGroup(this, 'AlbSecurityGroup', {
            vpc,
            allowAllOutbound: true,
            description: 'Security Group untuk ALB',
        });

        albSG.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), 'Allow HTTP');
        albSG.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), 'Allow HTTPS');

        // Import ACM Certificate dari ENV
        const certificate = certificatemanager.Certificate.fromCertificateArn(
            this,
            'Cert',
            props.acmArn
        );

        // Buat ALB
        const alb = new elbv2.ApplicationLoadBalancer(this, 'ALB', {
            vpc,
            internetFacing: true,
            securityGroup: albSG,
        });

        // Listener HTTPS
        alb.addListener('HttpsListener', {
            port: 443,
            certificates: [certificate],
            defaultAction: elbv2.ListenerAction.fixedResponse(200, {
                contentType: 'text/plain',
                messageBody: 'OK!',
            }),
        });

        // Listener HTTP -> Redirect ke HTTPS
        alb.addListener('HttpListener', {
            port: 80,
            defaultAction: elbv2.ListenerAction.redirect({
                protocol: 'HTTPS',
                port: '443',
                permanent: true,
            }),
        });

        new cdk.CfnOutput(this, 'ALBDNS', {
            value: alb.loadBalancerDnsName,
        });

        new cdk.CfnOutput(this, 'ALBArn', {
            value: alb.loadBalancerArn,
            exportName: `${this.stackName}-ALBArn`,
        });

        new cdk.CfnOutput(this, 'HttpsListenerArn', {
            value: alb.listeners[0].listenerArn,
            exportName: `${this.stackName}-HttpsListenerArn`,
        });

        new cdk.CfnOutput(this, 'ALBSecurityGroupId', {
            value: albSG.securityGroupId,
            exportName: `${this.stackName}-ALBSecurityGroupId`,
        });
    }
}
