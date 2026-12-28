import type { Reporter, TestResult, TestRunEndPayload } from '@rstest/core'
import { writeFileSync } from 'node:fs'

export interface JsonReportDump {
  cases: Array<{
    fullName: string
    name: string
    parentNames?: string[]
    testPath: string
    status: string
    meta?: Record<string, unknown>
    errors?: Array<{ message: string; name?: string }>
  }>
  summary?: TestRunEndPayload['summary']
  status?: TestRunEndPayload['status']
  coverageFiles: string[]
  unhandledErrors: Array<{ message: string; name?: string }>
}

export class JsonFileReporter implements Reporter {
  private readonly outputPath: string
  private readonly dump: JsonReportDump = {
    cases: [],
    coverageFiles: [],
    unhandledErrors: [],
  }

  constructor(outputPath: string) {
    this.outputPath = outputPath
  }

  onTestCaseResult(result: TestResult): void {
    this.dump.cases.push({
      fullName: result.fullName,
      name: result.name,
      parentNames: result.parentNames,
      testPath: result.relativeTestPath,
      status: result.status,
      meta: result.meta as Record<string, unknown> | undefined,
      errors: result.errors?.map((e) => ({
        message: e.message,
        name: e.name,
      })),
    })
  }

  onTestRunEnd(payload: TestRunEndPayload): void {
    this.dump.status = payload.status
    this.dump.summary = payload.summary
    this.dump.coverageFiles = payload.coverage
      ? Object.keys(payload.coverage)
      : []
    this.dump.unhandledErrors = (payload.unhandledErrors ?? []).map((e) => ({
      message: e.message,
      name: e.name,
    }))
    writeFileSync(this.outputPath, JSON.stringify(this.dump, null, 2), 'utf8')
  }
}
