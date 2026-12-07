---
title: RegressionTestSelector.jl の実装と「お気持ち」
author: abap34
date: 2026/12/07
tag: [Julia, RegressionTestSelector.jl, RegressionTestSelector, RTS, テスト, コンパイラ]
twitter_id: abap34
github_id: abap34
mail: abap0002@gmail.com
ogp_url: https://images.dog.ceo/breeds/chippiparai-indian/indian-chippiparai.jpg
description: JuliaCon Loca lTokyo で発表した RegressionTestSelector.jl の実装と「お気持ち」について書きます。
url: https://abap34.com/posts/rts.html
site_name: abap34's blog
twitter_site: abap34
---

## RegressionTestSelector.jl

こんにちわっぷ34, どうも abap34 です．


先日 JuliaCon Local Tokyo で RegressionTestSelector.jl という新しいパッケージについて発表しました.

{@ogp https://github.com/abap34/RegressionTestSelector.jl}

スライドはこちらで公開しています． (英語です 🙇)

{@ogp https://speakerdeck.com/abap34/slide-2d8e3020-4da5-4048-8cef-1c437599ecc9}


発表は 10 分と短かかったこともあり，いくつか説明しきれなかったところもあったので，ここでもうすこし詳しいバージョンの説明をしたいと思います．


このパッケージはいまのところ本番にいきなり投入できるほどの完成度があるとは思っていないのですが，最終的に多くの Julia 開発環境で採用されてもよさそうと思っており，そのための広報活動でもあります．


さらに， Julia コンパイラの API に詳しい人のアドバイスにより大幅に改善できるところがあってもよさそうだと思っています．何か使えそうなものや議論がありそうであれば是非教えてください．

各種締切に追われ散らかしているためやや駆け足になってしまいますが何卒よろしくお願いします．
(質問などあれば是非コメントください！)


## Regression Test Selector とは

ひとことでいえば「不要なテスト実行をスキップするツールです」

つぎのような図形の面積を計算するパッケージを考えてみます．


```julia
# Shapes.jl
circle_area(r) = 3.14 * r^2
rect_area(w, h) = w * h
```

次のようなテストがされているとします．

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


ここで，最高の品質を目指して円周率の精度をあげる次のような変更を行って PR を出したとしましょう．

```diff
- circle_area(r) = 3.14 * r^2
+ circle_area(r) = 3.14159 * r^2
```


すると，この際どうみても `"rect"` のテストセットは (その部分式ですら) 影響を受けることはありません．

したがってテスト結果も変わらないので，テストを実行する必要はありません．


このように「変更を受け取り，影響のないテストをスキップする」，そしてこれによりテスト時間を短縮するのが Regression Test Selector (RTS) と呼ばれるソフトウェアです．

![](https://github.com/abap34/RegressionTestSelector.jl/raw/main/assets/selection.gif)

多くのテストはそれまで蓄積されてきたものであり，前回成功していることが想定されます．したがって変化しないことを証明できればテストをスキップできます．

さらに，上手につくられたソフトウェアであれば変更は局所的，つまり一部の変更がソフトウェア全体に影響を及ぼすことは少ないはずです．

これらの観察に基づくと RTS により CI 時間が結構短縮されそうです！ (実際に末尾に評価を載せます)


LLM による開発が発展してくるにつれ，コードの規模は単純に大きくなっていますし，LLM による思いもよらない変更などの制御のためにも Regression Test は重要です．
さらにテスト自体の追加量も増えています．さらにさらにコードを書く時間も LLM のお陰で短縮されていますから，開発イテレーションの高速化のためには
CI の短縮がとても大事です．RTS を使うっきゃない！

![発表スライドより](rts/image.png)

## RTS を実装する

さて，では Julia で RTS をやるにはどうすればいいでしょうか．


RTS の基本的なやりかたは依存を捉えることです．


ここで，依存関係の定義のしかたはいろいろあると思いますが，ここでは
「コード片 A に想定されるどんな変更によってもコード片 B にあらわれる全ての部分式の評価が変わらないとき，依存しない」
(つまり，変わることがあるなら依存する) ということにしましょう．

例えば

```julia
circle_area(r) = 3.14 * r^2
```

というコード片 A と，想定される変更として「メソッドの中身 (`= 3.14 * r^2`) の変更」を考えてみます．


すると

```julia
rect_area(w, h) = w * h
@testset "rect" begin
    @test rect_area(2, 3) == 6
end
```

は A に依存しません． 逆に

```julia
@testset "circle" begin
    @test circle_area(1) == 3.14
    @test circle_area(2) < rect_area(4, 4)
end
```

は依存しますね．

![](rts/image-1.png)

ここで A に想定される変更が飛んできたときテストを含むようなコード片 B は

**依存関係がない** $\implies$ **テスト結果が変わらない** $\implies$ **スキップしてよい** が成立します．

しかし

**依存関係がある** $\implies$ **テスト結果が変わる**  $\implies$  **スキップしてはいけない** が成立するとは限りません．

たとえば今掲載したテスト:

```julia
@testset "circle" begin
    @test circle_area(1) == 3.14
    @test circle_area(2) < rect_area(4, 4)
end
```

のふたつめ (`@test circle_area(2) < rect_area(4, 4)`) は変更

```diff
- circle_area(r) = 3.14 * r^2
+ circle_area(r) = 3.14159 * r^2
```

があってもテストには **たまたま** パスしつづけます． 

したがってこの方針は「**安全側**」，つまり「**スキップしてはいけないやつをスキップしてしまう**」
もっともヤバいものを回避する側に倒したものといえます．


(ちなみに，このようなものスキップ漏れも間違えてスキップすることもないまともな RTS は作ることをできないことが証明できます)


## Julia で RTS を実装する

さて，では実際に RegressionTestSelector.jl を実装していきましょう．

現状のゴールとして「**ある程度の規模のパッケージの CI に組み込んで PR でのテスト時間を短縮する**」ということを目標にしています．

![](rts/image-9.png)

main ブランチでの変更は普通に実行して解析のための各種記録 (後述) を Actions のキャッシュに保存します．

その後，PR ブランチでテストがトリガされたときこの記録を読み取り，不要なテストをスキップするというのが基本的な流れです．


### テスト間の依存

さて，作るにあたって，先に UX について考えてしまいましょう．最も理想的にはこのパッケージは既存の Julia の
テストフレームワークに「ドロップイン」できるべきだと考えています．

![一行変えるだけで OK!](rts/image-3.png)

しかし，世の中はそんなに甘いわけではなく次のような **現実的に解決が難しい問題がある** と考えています．

以下のコードは私がある Julia のパッケージの開発をしているときに見たような気がするものを記憶で書いたものです．

```julia
io = IOBuffer()

write_hello!(io)

@test String(take!(io)) == "hello"

write_bye!(io)

@test String(take!(io)) == "bye"
```


このテストをスキップしていくことを考えましょう．

ここで，なんらかの方法により `@test String(take!(io)) == "hello"` のテストは絶対に成功することが示せたとしましょう．


ではこれの実行はしなくていいでしょうか? お察しのとおり **答えは No** です．


これをスキップすると `io` には `"hello"` が残されてしまい `@test String(take!(io)) == "bye"` が失敗します．

![](rts/image-4.png)

**つまり，パッケージの実装と異なり， テストのコードベースはさまざまな副作用に富んでいます．やめてーーー！！！**


さらに，これらの副作用を，少なくとも現時点では現実的に役に立つ精度で解析すること， (これは依存解析の部分的な問題といえます) は難しいと考えています．


現在 Julia コンパイラはエフェクト解析機能を備えていますが，多くの Julia の関数は `ccall` などの呼び出しにいきついてしまいなんらかの保証をつけることが難しいです．例えば以下のコードは [DataStructures.jl のテストコードを改変したもの](https://github.com/JuliaCollections/DataStructures.jl/blob/392160d2f8e145b93d436db566fed27463d2b696/test/test_sorting.jl#L34-L36) です．
 
```julia
@testset "Bug DataStructures.jl/#394" begin
    @test sort(OrderedDict(k=>string(k) for k in 1:3))[1] == "1"
end
```


一見無害なコードですが，現時点で特に工夫しないかぎりこのテストが他に影響を及ぼさないことを示すことは難しいです．

というのも整数の 10進数文字列への変換は [非常に最適化された実装](https://github.com/JuliaLang/julia/blob/a2721786cabae3ece9c714ef4a8a70da2e7c8c2e/base/intfuncs.jl#L984-L1019) をしているためこれらが安全であることを少なくともコンパイラは示せません．

```julia
julia> Base.infer_effects(string, (Int,))
(!c,!e,!re,!n,!t,!s,!m,!u,+o,!r)
```



ある程度工夫してこれを動かすべく頑張ってみたりもしましたが，
より締切がヤバくなり，さらに大量のトークンが燃えるにとどまり main ブランチのコードは一行も増えませんでした．


するとどうするのか? 結論としては 「**あなたの責任で依存をなくしてください． (ただし手助けはします)**」というのが方針です．


![](rts/image-5.png)

### ユーザインターフェース

さて，気をつけてと丸投げするのも悪いですから， RegressionTestSelector.jl は
そのためにさまざまな機能を提供しています．

#### 1. テストの依存を明示的に書くインターフェース

まず， **テストは依存が明示的にわかるように書き換え** てもらいます．

テストは次のように書かれます． [^1]

[^1]: これは TestItems.jl のインターフェースを PoC のために再実装しています．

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

ユーザは明示的に依存を考えるようになりますし，
セットアップはそれぞれ処理を行うので，さきほどのような副作用の問題は起きません．


##### 2. 実行順のランダム化

`@testitem` の実行順をランダムにして実行するオプション `RTS_SHUFFLE` を提供しています．

このもとでの実行を繰り返し結果が変わった場合依存があることがわかります．

![](rts/image-10.png)

#### 3． 軽量な依存の検査

非常にシンプルかつ軽量で，完全でも健全でもないテスト間依存チェッカーを提供しています．


これらの工夫によりユーザの意図しない依存を減らしツールを実用的にすることを目指しています．

### 実装

それでは実際の実装の話をしましょう！

が，細かい実装については定まっていない (後述します) のもあるのでここでは
「お気持ち」について述べます．


まず大前提として **誤ってテストをスキップしてしまうことは絶対に避ける** というのが目標です．

もちろん世の中バグは消えませんが，それでもこのソフトウェアは健全性に特別気をつかうべきものと理解しています．


その前提と， 言語特性上なかなか強いことを示すのは難しいという点を合わせてこのツールの基本的なメンタルモデルは

- **メソッドの実装の変更を上手く扱う**
- **それ以外の変更はよくあるケースから個別に対処する**
- **示すことが難しいが多くの場合問題ないケースはユーザが仮定を追加できるようにする** 


ということです．つまり，一般の変更をうまく扱うような仕組みの整備というよりは
もっとも頻繁と考えられるメソッドの変更はうまくカバーし，あとは少しずつ少しずつルールを追加していきたい，ということです．


実装では変更を受けとって色々示すものが「`Handler`」と名付けられていますが，これはこのような気持ちを反映したものです．

#### 1. メソッドの変更を扱う

メソッドの変更はつぎのようにして依存を解析することで行っています．

1. **テスト項目ごとに実行時に dispatch したメソッドを取得する**: テスト項目を 1 つずつ実行するとき `Core.methodtable.cache` を走査し，テストしているパッケージの型か関数を含むエントリから `MethodInstance` を取り出してそのエントリを無効 （`max_world` を 0） にします．次のテスト項目を実行するときには自分の呼び出しでキャッシュが再び埋まり，テスト項目ごとに「実行時に dispatch したメソッド」を得ることができます．
2. **`CodeInstances` の `edges` をたどる**: 静的に解決したディスパッチは 1 で取得した `MethodInstance` の `CodeInstance` の `edges` をたどることで得られます．

![](rts/image-7.png)

この結果を Actions の cache に Serialize して保存しておき， PR 時に読み込むことで，変更されたメソッドの影響を受けるテスト項目をスキップすることができます．

#### 2． 個別の変更を扱う

例えば `Definition` という `Handler` が用意されています．


これはグローバル定数と型の変更を扱います．

```julia
const SIDES = 4
perimeter(s::Square) = SIDES * s.a
```

ここで `SIDES` を `5` に変えたときに実行するのは，次の 2 種類のテスト項目だけです．

- `perimeter` を呼ぶテスト項目
- コードの中で `SIDES` を直接使うテスト項目


#### 3. ユーザが仮定を追加する

実際にはテスト結果に影響を及ぼすこともあるが実用的にはほぼ大丈夫といえるケースが多くあります．

例えば以下のコードは [JSON3.jl に含まれる precompile](https://github.com/quinnj/JSON3.jl/blob/9b38d57f9c6093ac631cd5c41be7dca536953167/src/workload.jl#L3-L20) (一部改変) です．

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

このコードは副作用ありまくりのやばいコードであり，
とくに工夫しないと，このようなコードがパッケージ読み込み時に実行されている場合に
RegressionTestSelector.jl がスキップできることを示すことは難しいです．


しかし，多くの場合 precompile の実行によってテストに影響があることは少ないでしょう．


そこで RegressionTestSelector.jl では 「**Assumption**」という機能を提供しており，
ユーザはいくつかの仮定を追加することができます．

たとえば `workloads` という仮定をオンにすると `@compile_workload` マクロの中身を単に無視します．


これにより precompile を含むパッケージでも実用的にスキップを行えます．
もちろん誤った仮定があればスキップは安全ではなくなります．


#### 全体のパイプライン

![](rts/image-8.png)


## 評価

では実際これは役に立つツールでしょうか? 


ここではいくらかの実パッケージの過去コミットを使って評価をしてみました．

### シナリオ

それぞれのレポジトリの各コミットを main への PR であったと想定し，
その場合の PR にかかる CI の累計時間を測定しました．

ここで，つぎの 5 つの方法を比較しています

1. **Full suite**: なんの手も加えず全てのテストを実行する
2. **Paths filter**: `src/` や `test/` などの結果に影響があるファイルに変更がなければスキップする． (ベースライン)
3. **Full suite (converted)**: `@testsnippet` と `@testitem` を用いた RegressionTestSelector.jl のスタイルに Opus 5.5 により変換したコードで全てのテストを実行する
4. **RegressionTestSelector.jl**: 変換したコードで RegressionTestSelector.jl により不要なテストをスキップする
5． **Paths filter + RegressionTestSelector.jl**: 2 と 4 の組み合わせ

![](rts/image-12.png)


### 結果

まずは StatsBase.jl の結果を示します．

![](rts/image-11.png)

横軸がコミット，縦軸が累計時間です．


まず，我々の形式に変換したためにそれぞれセットアップが別で行われますから，
通常の全て実行する場合より少し遅くなっています (黒の点線 > 黒の実線)

また，どちらも各コミットで大きくテストが変わらなかったため傾きは一定です．


つづいて Paths filter をみると，いくつかのコミットについて真横に推移しています．
これらは `src/` に変更がないためテスト時間が増えなかったことがわかります．

Paths filter を入れるだけで 3 割ほどの時間が削減できています．


つづいて本命の RegressionTestSelector.jl を確認すると

**多くのコミットについて傾きが小さく**  なっており，

**累計時間も大幅に削減できている** ことがわかります．

数字としては

| 方法 | 累計時間 (s) | 削減率 |
| --- | --- | --- |
| 全部 | 1119.1 | — |
| パスのフィルタ | 748.8 | 33.1% |
| RegressionTestSelector.jl | 411.5 | 63.2% |
| パスのフィルタ + RegressionTestSelector.jl | 375.2 | 66.5% |

となっています． **やったぜ！ 🎉**


各コミットについてどうなったかの表 (※ LLM によるサマリーです) は以下のようになります．

これを見ても詰めるべきところ (もっとスキップできるところも健全性の穴の候補も) ありますが概ねまともに動作しているのがわかるかと思います．

<details> 
<summary>StatsBase.jl のコミットごとのテスト実行結果</summary>

| k | コミット | コミットメッセージ | 変更の概要 | 変更したファイル | パスのフィルタ | RegressionTestSelector.jl | パスのフィルタ + RegressionTestSelector.jl | 全実行の理由 | 見逃し |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 6468df77 | Bump julia-actions/cache from 2 to 3 (#996) | CI の julia-actions/cache を v2 から v3 に上げる | .github/workflows/ci.yml | 動かさない | 選ばない（0/478） | 実行しない | — | — |
| 2 | 3e5382fa | Bump codecov/codecov-action from 5 to 6 (#997) | CI の codecov/codecov-action を v5 から v6 に上げる | .github/workflows/ci.yml | 動かさない | 選ばない（0/478） | 実行しない | — | — |
| 3 | 2ca4b277 | CompatHelper: bump compat for LogExpFunctions to 1, (keep existing compat) (#1000) | LogExpFunctions の compat を `0.3` から `0.3, 1` に広げる．バージョンを 0.34.10 から 0.34.11 に上げる | Project.toml | 動かす | 全実行（478/478） | 全実行（478/478） | 依存の解決結果が変わった（`another environment: DocStringExtensions 0.10.2`） | 0 |
| 4 | 5fda38f4 | Bump julia-actions/setup-julia from 2 to 3 (#999) | CI の julia-actions/setup-julia を v2 から v3 に上げる | .github/workflows/ci.yml | 動かさない | 選ばない（0/478） | 実行しない | — | — |
| 5 | eafd9354 | Fix `var`/`std` along a dimension with `UnitWeights` (#1001) | 次元に沿った重みつきの `var`・`std` で，重みの長さを `length(v)` ではなく `size(v, dim)` と比べる（1 行）．テストを足す．バージョンを 0.34.12 に上げる | Project.toml，src/moments.jl，test/moments.jl | 動かす | 一部（1/478） | 一部（1/478） | — | 0 |
| 6 | b8d458ae | Add hsm_mode: Half-Sample Mode for continuous data (#984) | `mode` にキーワード引数 `method`（`:frequency`・`:halfsample`）を足し，Half-Sample Mode を求める `_hsm_mode` を足す．これまでの本体は `_frequency_mode` に改名する．docstring とテストを足す | src/scalarstats.jl，test/scalarstats.jl | 動かす | 全実行（504/504） | 全実行（504/504） | 読み込み時に走ったかもしれないメソッド `Base.MPFR.BigFloat(::StatsBase.Mad_constant)` が変わった，または変わった型を読む．`Mad_constant` は同じファイルの `@irrational mad_constant` が定義する型．変わったと判定された原因は未調査 | 0 |
| 7 | f450868b | Bump codecov/codecov-action from 6 to 7 (#1002) | CI の codecov/codecov-action を v6 から v7 に上げる | .github/workflows/ci.yml | 動かさない | 選ばない（0/504） | 実行しない | — | — |
| 8 | 5ca1ea1b | Bump actions/checkout from 6 to 7 (#1003) | CI の actions/checkout を v6 から v7 に上げる | .github/workflows/ci.yml | 動かさない | 選ばない（0/504） | 実行しない | — | — |
| 9 | 3d939ef9 | Fix OOM/hang in histrange when bin width is below floating-point res (#1004) | `histrange` で刻みと bin の幅を値の浮動小数点の間隔（`eps`）以上にする．大きな同じ値で OutOfMemoryError になったり止まったりする問題（issue 972）を直す．テストを足す | src/hist.jl，test/hist.jl | 動かす | 一部（1/504） | 一部（1/504） | — | 0 |
| 10 | 58933b24 | Support JET@0.11 in tests (#993) | JET の compat を `0.9.18, 0.10` から `0.9.18, 0.12` にする．`@irrational mad_constant` を `@static if !isdefined(@__MODULE__, :Mad_constant)` で囲む．src/pairwise.jl の確かめ 1 行を `keys(first(x)) == keys(first(y))` に変える．test/jet.jl の JET の呼び方を変える | Project.toml，src/pairwise.jl，src/scalarstats.jl，test/jet.jl | 動かす | 全実行（504/504） | 全実行（504/504） | メソッドでない定義が変わった（src/scalarstats.jl の `@irrational mad_constant …` の行） | 0 |
| 11 | ad500fba | Fix: don't sample elements with weight 0 (#983) | 重みつきの `sample` で，浮動小数点の誤差で累積が足りないときに，重み 0 の要素を飛ばして戻る（6 行）．issue #982 のテストを足す | src/sampling.jl，test/sampling.jl | 動かす | 一部（31/505） | 一部（31/505） | — | 0 |
| 12 | cfe56047 | Escape pipes when writing a CoefTable as markdown (#1007) | CoefTable を markdown で書くときに，セルと行・列の名前の縦棒をエスケープする `escape_markdown_pipes` を足す．テストの依存に Markdown を足す | Project.toml，src/statmodels.jl，test/statmodels.jl | 動かす | 一部（35/510） | 一部（35/510） | — | 0 |
| 13 | 93abd51b | Bump version from 0.34.12 to 0.34.13 | バージョンを 0.34.12 から 0.34.13 に上げるだけ | Project.toml | 動かす | 選ばない（0/510） | 選ばない（0/510） | — | 0 |
| 14 | fcde3fca | Use IEEE comparison in binindex (#1010) | `binindex` の比較を `isless` から `<` に変え，-0.0 と 0.0 を同じに扱う．`_normalize_zero` と，範囲に -0.0 があるとエラーにする確かめを消す．テストを足す | src/hist.jl，test/hist.jl | 動かす | 一部（69/510） | 一部（69/510） | — | 0 |
| 15 | 326f6732 | CompatHelper: bump compat for JET in [extras] to 0.13, (keep existing compat) (#1014) | extras の JET の compat に 0.13 を足す（`0.9.18, 0.12, 0.13`） | Project.toml | 動かす | 選ばない（0/510） | 選ばない（0/510） | — | 0 |
| 16 | 21080041 | Test on the minimum supported Julia version in CI (#1024) | CI で試す最小の Julia の指定を `'min-patch'` から `'min'` に変える | .github/workflows/ci.yml | 動かさない | 選ばない（0/510） | 実行しない | — | — |
| 17 | dbf6053e | Replace CompatHelper with Dependabot (#1023) | CompatHelper の workflow を消し，dependabot.yml に Julia の依存の更新を足す．Project.toml に `[workspace]`（`projects = ["docs"]`）を足す | .github/dependabot.yml，.github/workflows/CompatHelper.yml，Project.toml | 動かす | 選ばない（0/510） | 選ばない（0/510） | — | 0 |
| 18 | e5603c29 | Accept abstract matrices in CoefTable (#1020) | CoefTable のコンストラクタが `Matrix` だけでなく `AbstractMatrix` を受ける．列を `eachcol` で取り出す．テストを足す | src/statmodels.jl，test/statmodels.jl | 動かす | 一部（24/511） | 一部（24/511） | — | 0 |
| 19 | 48662454 | Follow-up to #1020: store column views in CoefTable and reject offset arrays (#1026) | CoefTable が列をコピーせず `eachcol` の view のまま持つ．添字が 1 から始まらない配列を `Base.require_one_based_indexing` で拒む．テストを足す | src/statmodels.jl，test/statmodels.jl | 動かす | 一部（36/512） | 一部（36/512） | — | 0 |
| 20 | 26e7554f | Use the intended fallback threshold in Algorithm D (#1022) | Algorithm D から Algorithm A に切り替えるしきい値を `n/13` から `13n` に直す．n == 0 なら先に返し，最後に `x` を返す．部分配列は view で渡す．テストを足す．バージョンを 0.34.14 に上げる | Project.toml，src/sampling.jl，test/sampling.jl | 動かす | 一部（36/517） | 一部（36/517） | — | 0 |

</details>

ではさまざまなパッケージでの結果を示します．

![](rts/image-13.png)

このように当初の目標であった **大きなパッケージでのテスト時間の削減は概ね達成できている** と考えています．


一方で小さいパッケージではオーバーヘッドのために早くなりにくいか遅くなることもありますがこれは我々の目標ではないです．

## これだじゃダメなの? のコーナー


### カバレッジ

Julia は割とカジュアルにリフレクションが結果に現われる言語だと思っています．
例えば

```julia
@test sum(map(f, Int[])) === 0
```

の結果は  `f` の型推論の結果によります．

しかし `f` は一度も実行されないのでカバレッジには現われません．

さらに `@inferred` マクロによるテストもとても一般的です．


### JuliaInterpreter.jl

これで全てを観測するには Recursive に Interpret する必要があり，非常に遅いです．

われわれはスキップできる時間と比べて解析の時間を大幅に少なく抑える必要があり，そのために JuliaInterpreter.jl は使うことは難しいです．

また，リフレクションを観測できない点も同様です．

![](rts/image-14.png)

### 独自の解析をする

比較的ありうると思っていますが (幸い私の専門はプログラム解析アルゴリズムです)

個人的にはほかに綺麗にできる方法があるのであればあまり取りたくはないと思っています．

## 今後について 

いくらかの作り直しは必要だろうと考えています．
(知り合いの人以外に無闇に使って なんだこれは！ って怒られたら嫌だから知り合いに使ってもらいたいな，くらいの温度感)


Julia が動的な性質を持つ言語である以上，戦略としては動的解析を
しっかりやることが必要だろうと考えています．
一方で， Julia 言語にそのような基盤はまだなかなかないです．

たとえば JVM はそれらが整っており実装がしやすいです．
Go にも類似の仕組みがあるようです．これらのようなものを上手く活用できばより安全で綺麗に実装できると考えています．


**根本的な設計方針の変更でも，ささいな点でも，議論は大歓迎です！**


とにかく頑張っていきますので応援よろしくお願いします！


{@ogp https://github.com/abap34/RegressionTestSelector.jl}


## 今日の一曲

<iframe width="560" height="315" src="https://www.youtube.com/embed/oBFi3DwY8zw?si=6hNg7xLlpX27S7ut" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>