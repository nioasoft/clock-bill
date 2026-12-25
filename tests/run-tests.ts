#!/usr/bin/env tsx
/**
 * Simple test runner for unit tests
 * Run all test files in tests/unit directory
 */

import { execFile } from 'child_process';
import { availableParallelism } from 'os';
import { readdirSync } from 'fs';
import { join } from 'path';

const TEST_DIR = './tests/unit';

interface TestResult {
  file: string;
  success: boolean;
  duration: number;
}

/** Run one file in its own process; output is buffered so parallel runs don't interleave. */
function runTestFile(testFile: string): Promise<TestResult> {
  const startTime = Date.now();
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ['--import', 'tsx', join(TEST_DIR, testFile)],
      { cwd: process.cwd(), maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        console.log(`\n📁 ${testFile}\n${'='.repeat(60)}\n${stdout}${stderr}`);
        resolve({ file: testFile, success: !error, duration: Date.now() - startTime });
      }
    );
  });
}

async function main() {
  console.log('🧪 Clock-Bill Unit Test Suite');
  console.log('='.repeat(60));

  // Get all test files
  const testFiles = readdirSync(TEST_DIR)
    .filter(f => f.endsWith('.test.ts'))
    .sort();

  if (testFiles.length === 0) {
    console.log('⚠️  No test files found in', TEST_DIR);
    process.exit(0);
  }

  console.log(`\nFound ${testFiles.length} test file(s)\n`);

  // Run all tests
  // Files are independent processes; half the cores keeps the machine responsive.
  const startedAt = Date.now();
  const results: TestResult[] = [];
  const queue = [...testFiles];
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      results.push(await runTestFile(file));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.floor(availableParallelism() / 2)) }, worker));
  results.sort((a, b) => a.file.localeCompare(b.file));

  // Print summary
  console.log('\n' + '='.repeat(60));
  console.log('📊 Test Summary');
  console.log('='.repeat(60));

  const passed = results.filter(r => r.success).length;
  const failed = results.filter(r => !r.success).length;
  const totalDuration = Date.now() - startedAt;

  console.log(`\nTotal: ${testFiles.length} files`);
  console.log(`✅ Passed: ${passed}`);
  console.log(`❌ Failed: ${failed}`);
  console.log(`⏱️  Duration: ${(totalDuration / 1000).toFixed(2)}s\n`);

  // Print individual file results
  console.log('File Results:');
  console.log('-'.repeat(60));
  for (const result of results) {
    const status = result.success ? '✅' : '❌';
    const duration = `${result.duration}ms`;
    console.log(`  ${status} ${result.file.padEnd(30)} ${duration}`);
  }

  console.log('');

  // Exit with appropriate code
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(error => {
  console.error('❌ Test runner error:', error);
  process.exit(1);
});
