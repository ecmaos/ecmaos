import type { Chain, PublicClient, WalletClient } from 'viem'

export interface AccountInfo {
  name?: string
  address: string
  privateKey?: string
  mnemonic?: string
  type: 'local' | 'extension'
}

export interface StoredAccount {
  name?: string
  address: string
  privateKey?: string
  mnemonic?: string
  createdAt: string
}

export interface ClientConfig {
  chain?: Chain
  rpcUrl?: string
  chainId?: number
}

export interface ParsedArgs {
  options: Record<string, string | boolean>
  params: string[]
}

export interface CommandContext {
  publicClient: PublicClient
  walletClient?: WalletClient
  account?: AccountInfo
  config: ClientConfig
}

export type CommandHandler = (
  args: ParsedArgs,
  context: CommandContext,
  params: Host
) => Promise<number>

/** What a command reaches: the files, environment and terminal of the process, over Node's own APIs (see \`host.ts\`) */
export interface Shell {
  cwd: string
  envObject: Record<string, string | undefined>
  context: { fs: { promises: {
    exists(path: string): Promise<boolean>
    readFile(path: string, encoding: 'utf-8'): Promise<string>
    writeFile(path: string, data: string, options?: { mode?: number }): Promise<void>
    mkdir(path: string, options?: { recursive?: boolean }): Promise<unknown>
    unlink(path: string): Promise<void>
  } } }
}

export interface Host {
  args: string[]
  shell: Shell
  terminal: { writeln(text?: string): void }
}
