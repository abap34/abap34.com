---
title: RegressionTestSelector.jl — Its Implementation and the Thinking Behind It
author: abap34
date: 2026/12/07
tag: [Julia, RegressionTestSelector.jl, RegressionTestSelector, RTS, Testing, Compiler]
twitter_id: abap34
github_id: abap34
mail: abap0002@gmail.com
ogp_url: https://images.dog.ceo/breeds/chippiparai-indian/indian-chippiparai.jpg
description: The implementation of RegressionTestSelector.jl, which I presented at JuliaCon Local Tokyo, and the thinking behind it (English machine translation).
url: https://abap34.com/posts/rts_en.html
site_name: abap34's blog
twitter_site: abap34
---

> **This is a machine translation of the Japanese original.** If you have a translator you prefer, please use it on the original instead: [RegressionTestSelector.jl の実装と「お気持ち」](https://abap34.com/posts/rts.html)

## RegressionTestSelector.jl

Hellowap34! abap34 here.


The other day I gave a talk at JuliaCon Local Tokyo about a new package called RegressionTestSelector.jl.

{@ogp https://github.com/abap34/RegressionTestSelector.jl}

The slides are available here. (They're in English 🙇)

{@ogp https://speakerdeck.com/abap34/slide-2d8e3020-4da5-4048-8cef-1c437599ecc9}


The talk was a mere 10 minutes, so there were things I couldn't fully explain. Here's the slightly longer director's cut.


I don't think this package is ready to be thrown straight into production yet, but I do think it could eventually be adopted in lots of Julia development setups, so this post is also a bit of a PR campaign.


I also suspect there are places where a tip from someone who knows the Julia compiler's APIs inside out could improve things a lot. If you know of something handy, or want to discuss anything, please tell me!

I'm being chased around by all sorts of deadlines, so this will be a bit of a sprint. Bear with me.
(If you have any questions, please leave a comment!)


## What is a Regression Test Selector?

In a nutshell: "a tool that skips test runs you don't need."

Consider a package that computes the areas of shapes, like the following.


```julia
# Shapes.jl
circle_area(r) = 3.14 * r^2
rect_area(w, h) = w * h
```

Suppose it is tested as follows.

```julia
# test/runtests.jl
@testset "circle" begin
    @test circle_area(1) == 3.14
    @test circle_area(2) < rect_area(4, 4)
end

@testset "rect" begin
    @test rect_area(2, 3) == 6
end
```


Now, in pursuit of the highest possible quality, suppose we open a PR that makes pi more precise:

```diff
- circle_area(r) = 3.14 * r^2
+ circle_area(r) = 3.14159 * r^2
```


No matter how you look at it, the `"rect"` test set (not even a single subexpression of it) can be affected by this change.

So its test result does not change either, and there is no need to run it.


Software that "takes a change and skips the tests it cannot affect", and thereby shortens test time in this way, is called a Regression Test Selector (RTS).

![](https://github.com/abap34/RegressionTestSelector.jl/raw/main/assets/selection.gif)

Most tests have accumulated over time and can be expected to have passed last time. So if we can prove that a test's result does not change, we can skip it.

Moreover, in well-built software, changes should be local; that is, a change to one part should rarely affect the whole software.

Put these together, and an RTS looks like it could cut CI time quite a bit! (There's an actual evaluation at the end.)


As LLM-driven development takes off, codebases are simply getting bigger, and regression tests matter for reining in the surprising things LLMs do to your code.
On top of that, more tests are being added. And on top of *that*, LLMs have made writing code faster, so to speed up the development loop, shortening CI is a big deal. RTS is the only way!

![From the slides of the talk](rts/image.png)

## Implementing an RTS

So, how can we do RTS in Julia?


The basic approach of RTS is to capture dependencies.


There are various ways to define a dependency, but here let us say that
"code fragment B does not depend on code fragment A when no anticipated change to A changes the evaluation of any subexpression that appears in B"
(that is, B depends on A if such a change can happen).

For example, consider the code fragment A

```julia
circle_area(r) = 3.14 * r^2
```

and, as the anticipated change, "a change to the body of the method (`= 3.14 * r^2`)".


Then

```julia
rect_area(w, h) = w * h
@testset "rect" begin
    @test rect_area(2, 3) == 6
end
```

does not depend on A. On the other hand,

```julia
@testset "circle" begin
    @test circle_area(1) == 3.14
    @test circle_area(2) < rect_area(4, 4)
end
```

does, of course.

![](rts/image-1.png)

Now, when an anticipated change to A arrives, for a code fragment B that contains tests,

**no dependency** $\implies$ **the test result does not change** $\implies$ **it may be skipped** holds.

However,

**there is a dependency** $\implies$ **the test result changes** $\implies$ **it must not be skipped** does not necessarily hold.

For example, the second test in the test set shown above:

```julia
@testset "circle" begin
    @test circle_area(1) == 3.14
    @test circle_area(2) < rect_area(4, 4)
end
```

(`@test circle_area(2) < rect_area(4, 4)`) keeps passing **by chance** even with the change

```diff
- circle_area(r) = 3.14 * r^2
+ circle_area(r) = 3.14159 * r^2
```

So this policy errs on the "**safe side**": it steers clear of the scariest mistake of all, "**skipping a test that must not be skipped**".


(Incidentally, one can prove that it is impossible to build a proper RTS that never runs unnecessary tests and never wrongly skips one.)


## Implementing an RTS in Julia

Alright, let's actually build RegressionTestSelector.jl.

The current goal is to "**plug it into the CI of reasonably large packages and shorten the test time of PRs**".

![](rts/image-9.png)

Changes on the main branch run the tests normally and save various records for the analysis (described later) in the Actions cache.

Then, when tests are triggered on a PR branch, the tool reads these records and skips the unnecessary tests. That is the basic flow.


### Dependencies between tests

Before building anything, let's think about the UX. Ideally, this package should just "drop in" to Julia's existing test framework.

![Change just one line and you're done!](rts/image-3.png)

But life isn't that sweet: I think there is a **problem that is hard to solve in practice**.

The code below is written from memory, based on something I'm fairly sure I saw while working on some Julia package.

```julia
io = IOBuffer()

write_hello!(io)

@test String(take!(io)) == "hello"

write_bye!(io)

@test String(take!(io)) == "bye"
```


Let us think about skipping parts of this test.

Suppose that, by some means, we could show that the test `@test String(take!(io)) == "hello"` always succeeds.


Can we skip running it, then? As you've probably guessed, **the answer is No**.


If we skip it, `"hello"` stays in `io`, and `@test String(take!(io)) == "bye"` fails.

![](rts/image-4.png)

**In other words, unlike a package's implementation, test code is full of all sorts of side effects. Noooooo!!!**


Furthermore, I think it is difficult, at least for now, to analyze these side effects (which is a subproblem of dependency analysis) with a precision that is useful in practice.


The Julia compiler currently has an effect analysis, but many Julia functions end up in calls such as `ccall`, which makes it hard to give any guarantee. For example, the code below is [a modified version of a test of DataStructures.jl](https://github.com/JuliaCollections/DataStructures.jl/blob/392160d2f8e145b93d436db566fed27463d2b696/test/test_sorting.jl#L34-L36).

```julia
@testset "Bug DataStructures.jl/#394" begin
    @test sort(OrderedDict(k=>string(k) for k in 1:3))[1] == "1"
end
```


It looks harmless, but without some special trick, it's currently hard to show that this test has no effect on the others.

This is because converting an integer to a decimal string uses [a highly optimized implementation](https://github.com/JuliaLang/julia/blob/a2721786cabae3ece9c714ef4a8a70da2e7c8c2e/base/intfuncs.jl#L984-L1019), so at least the compiler cannot show that it is safe.

```julia
julia> Base.infer_effects(string, (Int,))
(!c,!e,!re,!n,!t,!s,!m,!u,+o,!r)
```



I did try pretty hard to make this work with some cleverness, but all it achieved was making my deadlines even scarier and sending a mountain of tokens up in flames. Not a single line made it into the main branch.


So what now? The conclusion, and the policy: "**Get rid of the dependencies yourself, at your own risk. (But we'll help.)**"


![](rts/image-5.png)

### User interface

Just saying "be careful, good luck!" and walking away would be rude, so RegressionTestSelector.jl provides a bunch of features to help.

#### 1. An interface for writing the dependencies of tests explicitly

First, we ask users to **rewrite their tests so that their dependencies are explicit**.

Tests are written as follows. [^1]

[^1]: This reimplements the interface of TestItems.jl for a PoC.

```julia
@testsnippet Buffer begin
    io = IOBuffer() # fresh for each test unit
end

@testitem "first" setup=[Buffer] begin
    something_write_to(io)
    @test String(take!(io)) == """..."""
end

@testitem "second" setup=[Buffer] begin
    something_else_write_to(io)
    @test String(take!(io)) == """..."""
end
```

Users come to think about dependencies explicitly, and since each test item runs its own setup, the side-effect problem above does not arise.


#### 2. Randomized execution order

We provide an option, `RTS_SHUFFLE`, that runs the `@testitem`s in a random order.

If the results change across repeated runs under it, there is a dependency.

![](rts/image-10.png)

#### 3. A lightweight dependency check

We provide a very simple and lightweight checker for dependencies between tests, which is neither complete nor sound.


With these measures, we aim to reduce dependencies the user did not intend and make the tool practical.

### Implementation

Now let's talk about the actual implementation!

...Well, some of the details aren't settled yet (more on that later), so here I'll mostly talk about the "thinking behind it".


First of all, the most basic goal is to **never skip a test by mistake**.

Of course, bugs never go extinct, but I still see this as software that has to be especially careful about soundness.


Combining that premise with the fact that the nature of the language makes it hard to show strong properties, the basic mental model of this tool is:

- **Handle changes to the implementation of methods well**
- **Handle other changes case by case, starting from the common ones**
- **Let users add assumptions for cases that are hard to show but fine in most cases**


In other words, rather than building a mechanism that handles general changes well, I want to cover method changes, which I consider the most frequent, well, and then add rules little by little.


In the implementation, the components that take a change and show various things are named "`Handler`", which reflects this thinking.

#### 1. Handling method changes

Method changes are handled by analyzing dependencies as follows.

1. **Get the methods each test item dispatched at run time**: When running the test items one by one, we walk `Core.methodtable.cache`, take the `MethodInstance` out of every entry that involves a type or function of the package under test, and invalidate that entry (set `max_world` to 0). When the next test item runs, its own calls fill the cache again, so we get "the methods dispatched at run time" for each test item.
2. **Follow the `edges` of the `CodeInstance`s**: Statically resolved dispatches are found by following the `edges` of the `CodeInstance`s of the `MethodInstance`s obtained in step 1.

![](rts/image-7.png)

We serialize this result, save it in the Actions cache, and read it when a PR runs, so that we can skip the test items not affected by the changed methods.

#### 2. Handling individual kinds of changes

For example, there is a `Handler` called `Definition`.


It handles changes to global constants and types.

```julia
const SIDES = 4
perimeter(s::Square) = SIDES * s.a
```

When `SIDES` is changed to `5`, only the following two kinds of test items run:

- test items that call `perimeter`
- test items whose code uses `SIDES` directly


#### 3. Letting users add assumptions

There are many cases that can in fact affect test results but are almost always fine in practice.

For example, the code below is [the precompile workload of JSON3.jl](https://github.com/quinnj/JSON3.jl/blob/9b38d57f9c6093ac631cd5c41be7dca536953167/src/workload.jl#L3-L20) (partly modified).

```julia
@compile_workload begin
    str = """{"a": 1, "b": "hello, world", ...}"""
    JSON3.read(IOBuffer(str))
    json = JSON3.read(str)
    # ...
    JSON3.write(IOBuffer(), json)
    JSON3.pretty(IOBuffer(), json)
end
```

This code is a minefield of side effects, and without some special trick, when code like this runs at package load time, it's hard for RegressionTestSelector.jl to show that skipping is safe.


But in most cases running the precompile workload is hardly going to affect the tests.


So RegressionTestSelector.jl provides a feature called "**Assumption**", which lets users add some assumptions.

For example, turning on the assumption `workloads` simply ignores the contents of the `@compile_workload` macro.


This makes skipping practical even for packages with precompile workloads.
Of course, if an assumption is wrong, skipping is no longer safe.


#### The whole pipeline

![](rts/image-8.png)


## Evaluation

So, is this actually a useful tool?


Here I evaluated it using past commits of some real packages.

### Scenario

We assumed that each commit of each repository was a PR to main, and measured the cumulative CI time those PRs would take.

We compare the following five methods:

1. **Full suite**: run all the tests without any changes
2. **Paths filter**: skip if nothing changed in files that affect the results, such as `src/` and `test/` (baseline)
3. **Full suite (converted)**: run all the tests with the code converted by Opus 5.5 into the RegressionTestSelector.jl style using `@testsnippet` and `@testitem`
4. **RegressionTestSelector.jl**: skip unnecessary tests with RegressionTestSelector.jl on the converted code
5. **Paths filter + RegressionTestSelector.jl**: the combination of 2 and 4

![](rts/image-12.png)


### Results

First, here are the results for StatsBase.jl.

![](rts/image-11.png)

The horizontal axis is the commit, and the vertical axis is the cumulative time.


First, because the tests were converted into our format, each setup runs separately, so it is a little slower than running everything normally (black dotted line > black solid line).

Also, since the tests did not change much in any commit, both slopes are constant.


Next, looking at the Paths filter, it stays flat for several commits.
These are commits with no change in `src/`, so the test time did not increase.

Just adding the Paths filter cuts about 30% of the time.


And now, the star of the show, RegressionTestSelector.jl:

**the slope is smaller for many commits**,

and **the cumulative time is cut substantially**.

In numbers:

| Method | Cumulative time (s) | Reduction |
| --- | --- | --- |
| Full suite | 1119.1 | — |
| Paths filter | 748.8 | 33.1% |
| RegressionTestSelector.jl | 411.5 | 63.2% |
| Paths filter + RegressionTestSelector.jl | 375.2 | 66.5% |

**Yesss! 🎉**


The table below shows what happened for each commit (※ summarized by an LLM).

There are still things to tighten up (both places where more could be skipped and candidate soundness holes), but I think you can see it mostly behaves itself.

<details>
<summary>Test runs for each commit of StatsBase.jl</summary>

| k | Commit | Commit message | Summary of the change | Changed files | Paths filter | RegressionTestSelector.jl | Paths filter + RegressionTestSelector.jl | Why everything ran | Missed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 6468df77 | Bump julia-actions/cache from 2 to 3 (#996) | Bumps julia-actions/cache in CI from v2 to v3 | .github/workflows/ci.yml | does not run | none (0/478) | does not run | — | — |
| 2 | 3e5382fa | Bump codecov/codecov-action from 5 to 6 (#997) | Bumps codecov/codecov-action in CI from v5 to v6 | .github/workflows/ci.yml | does not run | none (0/478) | does not run | — | — |
| 3 | 2ca4b277 | CompatHelper: bump compat for LogExpFunctions to 1, (keep existing compat) (#1000) | Widens the compat of LogExpFunctions from `0.3` to `0.3, 1`; bumps the version from 0.34.10 to 0.34.11 | Project.toml | runs | all (478/478) | all (478/478) | The resolved dependencies changed (`another environment: DocStringExtensions 0.10.2`) | 0 |
| 4 | 5fda38f4 | Bump julia-actions/setup-julia from 2 to 3 (#999) | Bumps julia-actions/setup-julia in CI from v2 to v3 | .github/workflows/ci.yml | does not run | none (0/478) | does not run | — | — |
| 5 | eafd9354 | Fix `var`/`std` along a dimension with `UnitWeights` (#1001) | In weighted `var`/`std` along a dimension, compares the length of the weights with `size(v, dim)` instead of `length(v)` (1 line); adds tests; bumps the version to 0.34.12 | Project.toml, src/moments.jl, test/moments.jl | runs | some (1/478) | some (1/478) | — | 0 |
| 6 | b8d458ae | Add hsm_mode: Half-Sample Mode for continuous data (#984) | Adds the keyword argument `method` (`:frequency`, `:halfsample`) to `mode` and `_hsm_mode`, which computes the Half-Sample Mode; renames the former body to `_frequency_mode`; adds a docstring and tests | src/scalarstats.jl, test/scalarstats.jl | runs | all (504/504) | all (504/504) | A method that may have run at load time, `Base.MPFR.BigFloat(::StatsBase.Mad_constant)`, changed or reads a changed type. `Mad_constant` is the type defined by `@irrational mad_constant` in the same file. Why it was judged changed has not been investigated | 0 |
| 7 | f450868b | Bump codecov/codecov-action from 6 to 7 (#1002) | Bumps codecov/codecov-action in CI from v6 to v7 | .github/workflows/ci.yml | does not run | none (0/504) | does not run | — | — |
| 8 | 5ca1ea1b | Bump actions/checkout from 6 to 7 (#1003) | Bumps actions/checkout in CI from v6 to v7 | .github/workflows/ci.yml | does not run | none (0/504) | does not run | — | — |
| 9 | 3d939ef9 | Fix OOM/hang in histrange when bin width is below floating-point res (#1004) | In `histrange`, keeps the step and the bin width at least the floating-point spacing of the values (`eps`); fixes the OutOfMemoryError/hang with large identical values (issue 972); adds tests | src/hist.jl, test/hist.jl | runs | some (1/504) | some (1/504) | — | 0 |
| 10 | 58933b24 | Support JET@0.11 in tests (#993) | Changes the compat of JET from `0.9.18, 0.10` to `0.9.18, 0.12`; wraps `@irrational mad_constant` in `@static if !isdefined(@__MODULE__, :Mad_constant)`; changes one check in src/pairwise.jl to `keys(first(x)) == keys(first(y))`; changes how test/jet.jl calls JET | Project.toml, src/pairwise.jl, src/scalarstats.jl, test/jet.jl | runs | all (504/504) | all (504/504) | A definition that is not a method changed (the `@irrational mad_constant …` line of src/scalarstats.jl) | 0 |
| 11 | ad500fba | Fix: don't sample elements with weight 0 (#983) | In weighted `sample`, steps back over elements of weight 0 when floating-point error leaves the cumulative weight short (6 lines); adds a test for issue #982 | src/sampling.jl, test/sampling.jl | runs | some (31/505) | some (31/505) | — | 0 |
| 12 | cfe56047 | Escape pipes when writing a CoefTable as markdown (#1007) | Adds `escape_markdown_pipes`, which escapes vertical bars in cells and row/column names when writing a CoefTable as markdown; adds Markdown to the test dependencies | Project.toml, src/statmodels.jl, test/statmodels.jl | runs | some (35/510) | some (35/510) | — | 0 |
| 13 | 93abd51b | Bump version from 0.34.12 to 0.34.13 | Only bumps the version from 0.34.12 to 0.34.13 | Project.toml | runs | none (0/510) | none (0/510) | — | 0 |
| 14 | fcde3fca | Use IEEE comparison in binindex (#1010) | Changes the comparison in `binindex` from `isless` to `<`, treating -0.0 and 0.0 alike; removes `_normalize_zero` and the check that errors on ranges containing -0.0; adds tests | src/hist.jl, test/hist.jl | runs | some (69/510) | some (69/510) | — | 0 |
| 15 | 326f6732 | CompatHelper: bump compat for JET in [extras] to 0.13, (keep existing compat) (#1014) | Adds 0.13 to the compat of JET in extras (`0.9.18, 0.12, 0.13`) | Project.toml | runs | none (0/510) | none (0/510) | — | 0 |
| 16 | 21080041 | Test on the minimum supported Julia version in CI (#1024) | Changes the minimum Julia tested in CI from `'min-patch'` to `'min'` | .github/workflows/ci.yml | does not run | none (0/510) | does not run | — | — |
| 17 | dbf6053e | Replace CompatHelper with Dependabot (#1023) | Removes the CompatHelper workflow and adds Julia dependency updates to dependabot.yml; adds `[workspace]` (`projects = ["docs"]`) to Project.toml | .github/dependabot.yml, .github/workflows/CompatHelper.yml, Project.toml | runs | none (0/510) | none (0/510) | — | 0 |
| 18 | e5603c29 | Accept abstract matrices in CoefTable (#1020) | The CoefTable constructor accepts any `AbstractMatrix`, not only `Matrix`; takes the columns with `eachcol`; adds tests | src/statmodels.jl, test/statmodels.jl | runs | some (24/511) | some (24/511) | — | 0 |
| 19 | 48662454 | Follow-up to #1020: store column views in CoefTable and reject offset arrays (#1026) | CoefTable keeps the columns as `eachcol` views instead of copies; rejects arrays whose indices do not start at 1 with `Base.require_one_based_indexing`; adds tests | src/statmodels.jl, test/statmodels.jl | runs | some (36/512) | some (36/512) | — | 0 |
| 20 | 26e7554f | Use the intended fallback threshold in Algorithm D (#1022) | Fixes the threshold for switching from Algorithm D to Algorithm A from `n/13` to `13n`; returns early when n == 0 and returns `x` at the end; passes subarrays as views; adds tests; bumps the version to 0.34.14 | Project.toml, src/sampling.jl, test/sampling.jl | runs | some (36/517) | some (36/517) | — | 0 |

</details>

Now here are the results on various packages.

![](rts/image-13.png)

So I think the original goal, **reducing the test time of large packages, is largely achieved**.


On the other hand, for small packages the overhead makes it hard to win, and it can even lose, but that's not what we're going for.

## The "Can't you just use X?" corner


### Coverage

I think Julia is a language in which reflection shows up in results quite casually.
For example, the result of

```julia
@test sum(map(f, Int[])) === 0
```

depends on the result of type inference of `f`.

But `f` is never executed, so it does not show up in coverage.

Moreover, tests with the `@inferred` macro are very common.


### JuliaInterpreter.jl

To observe everything with it, we would have to interpret recursively, which is very slow.

We need to keep the analysis time much smaller than the time we can skip, which makes JuliaInterpreter.jl hard to use.

It also cannot observe reflection, as above.

![](rts/image-14.png)

### Writing our own analysis

I think this is a fairly realistic option (luckily, program analysis algorithms happen to be my field),

but personally I'd rather not go down this road if there's a cleaner way.

## What's next

I think some rework will be needed.
(The vibe is roughly: I'd love for people I know to try it first, because I'd hate for a random stranger to use it carelessly and yell "what on earth is this!")


Since Julia is a language with dynamic properties, I think the strategy has to be doing dynamic analysis properly.
On the other hand, Julia does not yet really have the infrastructure for that.

For example, the JVM has this in place, which makes implementation easier.
Go seems to have a similar mechanism. I think making good use of things like these would allow a safer and cleaner implementation.


**Discussion is very welcome, whether about fundamental design decisions or small details!**


Anyway, I'll keep at it, so please cheer me on!


{@ogp https://github.com/abap34/RegressionTestSelector.jl}


## Today's song

<iframe width="560" height="315" src="https://www.youtube.com/embed/oBFi3DwY8zw?si=6hNg7xLlpX27S7ut" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
