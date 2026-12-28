/** What is typed into the lines of an opened thing and not kept yet, over what the thing itself says there. */
export class Typed<Name extends string> {
  private lines = $state<Partial<Record<Name, string>>>({});
  /** `keep` takes a line once it is left; it drops it when it is saved, or was not understood. */
  constructor(private said: () => Record<Name, string>, private keep: (name: Name, text: string) => void) {}
  text = (name: Name) => this.lines[name] ?? this.said()[name];
  write = (name: Name, text: string) => { this.lines[name] = text; };
  drop = (name: Name) => { delete this.lines[name]; };
  leave = (name: Name) => {
    const text = this.lines[name];
    if (text === undefined) return;
    if (text.trim() === this.said()[name].trim()) this.drop(name);
    else this.keep(name, text.trim());
  };
}
