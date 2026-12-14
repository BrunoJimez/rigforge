import type { RigApp } from '../app';

export interface ViewInstance {
  html: string;
  mount(root: HTMLElement, app: RigApp): void;
  tick?(root: HTMLElement, app: RigApp): void;
  destroy?(): void;
}

export type ViewFactory = (app: RigApp) => ViewInstance;
