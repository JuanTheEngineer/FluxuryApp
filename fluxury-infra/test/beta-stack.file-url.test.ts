import { describe, it, expect } from '@jest/globals'
import * as cdk from 'aws-cdk-lib'
import { Template } from 'aws-cdk-lib/assertions'
import { BetaStack } from '../lib/beta-stack'

/**
 * POST /sessions/{id}/file-url is how the browser gets file links. It must
 * exist, require a signed-in user at the API Gateway door (the Lambda checks
 * ownership on top), and have no unauthenticated method.
 */
const app = new cdk.App()
const stack = new BetaStack(app, 'TestBeta', {
  env: { account: '123456789012', region: 'us-east-1' },
  environment: 'beta',
} as any)
const t = Template.fromStack(stack)

function methodsOn(pathPart: string): any[] {
  const resources = t.findResources('AWS::ApiGateway::Resource', { Properties: { PathPart: pathPart } })
  const ids = Object.keys(resources)
  return Object.values(t.findResources('AWS::ApiGateway::Method'))
    .filter((m: any) => ids.includes(m.Properties.ResourceId?.Ref))
    .map((m: any) => m.Properties)
}

describe('file-url route', () => {
  const methods = methodsOn('file-url')

  it('exists, with POST only', () => {
    expect(methods.map((m) => m.HttpMethod).filter((m) => m !== 'OPTIONS')).toEqual(['POST'])
  })

  it('requires a Cognito sign-in (no open method)', () => {
    for (const m of methods.filter((m) => m.HttpMethod !== 'OPTIONS')) {
      expect(m.AuthorizationType).toBe('COGNITO_USER_POOLS')
      expect(m.AuthorizerId).toBeDefined()
    }
  })

  it('is a child of /sessions/{id}', () => {
    const resources = t.findResources('AWS::ApiGateway::Resource')
    const fileUrl: any = Object.values(resources).find((r: any) => r.Properties.PathPart === 'file-url')
    const parent: any = resources[fileUrl.Properties.ParentId.Ref]
    expect(parent.Properties.PathPart).toBe('{id}')
  })
})

describe('sessions Lambda can sign links', () => {
  it('has s3:GetObject and s3:PutObject (a link is only as strong as its signer)', () => {
    const fn = Object.entries(t.findResources('AWS::Lambda::Function')).find(([id]) => id.startsWith('SessionsFunction'))!
    const roleId = (fn[1] as any).Properties.Role['Fn::GetAtt'][0]
    const actions = Object.values(t.findResources('AWS::IAM::Policy'))
      .filter((p: any) => p.Properties.Roles?.some((r: any) => r.Ref === roleId))
      .flatMap((p: any) => p.Properties.PolicyDocument.Statement)
      .flatMap((s: any) => (Array.isArray(s.Action) ? s.Action : [s.Action]))
    const has = (wanted: string) => actions.some((a: string) => a === wanted || (a.endsWith('*') && wanted.startsWith(a.slice(0, -1))))
    expect(has('s3:GetObject')).toBe(true)
    expect(has('s3:PutObject')).toBe(true)
  })
})
