# Rules when coding Rust

This is a list of behaviors that were observed that the toolchain itself does not guard against.

## Do not use `.unwrap()`

- Do not circumvent it with `#![allow(clippy::unwrap_unused)]`
- Do not use `.unwrap()` in tests: It is not idiomatic, but lazy.
- Use `.expect("something helpful")` in tests
- Use proper error handling outside of tests

## Use workspace-inherited dependencies

- List dependencies in the workspace Cargo.toml
- Inherit dependencies in crates with `workspace = true`
