# context-card

Claude Code의 **입력창 바로 위에 컨텍스트 사용량을 늘 보여 주는** 플러그인입니다.
`/context`를 입력해야 보이던 정보를 항상 볼 수 있습니다. Claude 데스크톱 앱의 **Code 탭**과 터미널에서 씁니다. 일반 채팅 화면에는 나오지 않습니다.

- **컨텍스트:** Claude가 한 대화에서 한 번에 기억할 수 있는 공간입니다. 가득 차면 앞의 대화를 요약해 자리를 비웁니다(압축).
- **토큰:** 그 공간을 재는 단위입니다. `167.2k`는 약 167,200토큰입니다.

## 화면 보는 법

**접었을 때**

```
컨텍스트 42%  ▬▬▬▬──────  167.2k / 400.0k  [내역]
```

지금 42%를 썼고, 전체 400.0k 중 167.2k를 쓰고 있다는 뜻입니다.

**[내역]을 눌러 펼쳤을 때**

```
컨텍스트 42%  ▬▬▬▬──────  167.2k / 400.0k  [접기]
● 대화 104.8k  ● MCP 21.1k  ● 도구 19.4k  ● 프롬프트 10.2k  ● 스킬 6.8k  …  ● 여유분 33.0k  압축 기준 367.0k
```

무엇이 공간을 쓰고 있는지 큰 것부터 나옵니다.

| 이름 | 뜻 |
|---|---|
| 대화 | 주고받은 메시지와 작업 결과 |
| MCP · MCP안내 | 연결한 외부 서비스(커넥터)의 도구와 사용 안내 |
| 도구 | Claude Code에 들어 있는 기본 도구 |
| 프롬프트 | Claude Code의 기본 지시문 |
| 스킬 | 사용할 수 있는 스킬 목록 |
| 메모리 | `CLAUDE.md` 같은 지침 파일 |
| 에이전트 | 직접 추가한 에이전트 |
| 여유분 | 압축을 위해 비워 두는 자리. 사용량에 들어가지 않습니다 |
| **압축 기준** | 사용량이 이 값에 이르면 대화가 자동으로 요약됩니다. 따로 할 일은 없고 그대로 이어서 쓰면 됩니다 |

색과 값은 `/context`와 같은 기준입니다.

## 설치

### 먼저 확인하기

- **Claude Code 2.1.333 이상**이 필요합니다. Code 탭이나 터미널의 대화 입력창에 `/status`를 입력하고 Enter를 누르면 **Claude Code** 줄에 버전이 나옵니다. 더 오래된 버전이면 먼저 업데이트하세요.
- Windows 11의 데스크톱 앱과 터미널(Claude Code 2.1.347)에서 동작을 확인했습니다. Mac, Linux, VS Code 확장에서는 확인하지 않았습니다.

### 데스크톱 앱에서 설치

1. Code 탭에서 입력창 옆 **+** 버튼을 누르고, 나온 메뉴에서 아래 중 보이는 것을 누릅니다.
   - **Add plugins(플러그인 추가)**
   - 또는 **Plugins(플러그인)** → **Browse plugins(플러그인 탐색)**. 이것이 없으면 **Manage plugins(플러그인 관리)**
2. **Add marketplace(마켓플레이스 추가)** 를 누르고 아래 주소를 그대로 붙여 넣습니다. 마켓플레이스는 플러그인을 받아 오는 곳입니다.

   ```
   jebi2040/context-card
   ```

3. 목록에 나온 **context-card** 의 **Add plugin(플러그인 추가)** 을 누릅니다.
   설치 범위를 물으면 **사용자(User)** 를 고릅니다. 모든 폴더에서 쓸 수 있습니다.
4. **Claude 앱을 완전히 종료했다가 다시 켭니다.** 창만 닫으면 종료되지 않습니다.
   - Windows: 작업 표시줄 오른쪽 아래의 Claude 아이콘을 오른쪽 클릭 → 종료
   - Mac: `Cmd+Q`
5. 대화방에서 메시지를 하나 보내면 입력창 위에 줄이 나타납니다.

### 터미널에서 설치

1. `claude`를 실행하고 아래 명령을 입력합니다. (데스크톱 앱의 입력창에서는 동작하지 않습니다)

   ```
   /plugin install context-card --marketplace jebi2040/context-card
   ```

2. 마켓플레이스를 추가할지 물으면 `y`를 누릅니다.
3. **Install for you (user scope)** 를 고르고 Enter를 누릅니다.
4. `Plugin is now active`가 나오면 바로 줄이 나타납니다.

## 사용법

| 하고 싶은 것 | 방법 | 기억되는 범위 |
|---|---|---|
| 항목별 내역만 펼치기 / 접기 | 줄 오른쪽의 **[내역]** / **[접기]** 누르기 | 다음에 여는 모든 대화방 |
| 줄 전체를 끄기 / 켜기 | 대화 입력창에 `/context-card` 입력 | 그 대화방만 |

꺼 둔 줄은 앱을 다시 켜도 꺼져 있습니다. `/clear`로 대화를 비우거나, 끄기 전 메시지로 되감으면 다시 켜집니다.

## 줄이 나타나지 않을 때

1. 메시지를 하나 보내 봅니다.
2. `/context-card`를 입력합니다.
   - "껐습니다"가 나오면 한 번 더 입력해 켭니다.
   - 그런 명령이 없다고 나오면 앱을 완전히 종료했다가 다시 켭니다.
3. `/status`에서 Claude Code 버전이 2.1.333 이상인지 봅니다.
4. 플러그인 관리 화면에서 context-card가 켜져 있는지 봅니다.
5. 아래 환경에서는 동작하지 않습니다.
   - 휴대폰 화면(Remote Control)
   - 데스크톱 앱의 WSL 세션
   - 내 PC에만 설치한 상태의 SSH 세션과 클라우드 세션
   - `settings.json`에 `"disableAllHooks": true`가 있거나, 회사 정책으로 막은 경우

   ([동작하는 환경 공식 안내](https://code.claude.com/docs/en/plugins/mods/overview#where-mods-run))

## 자주 묻는 질문

**사용량(요금)이 더 드나요?**
아니요. AI 모델을 부르지 않습니다. 내역을 펼쳐 둔 동안에만 `/context`와 같은 무료 토큰 계산 요청을 보냅니다.

**내 파일이나 대화를 다른 곳으로 보내나요?**
아니요. 이 플러그인은 파일이나 외부 네트워크에 접근하지 않습니다. Claude Code가 알려 주는 사용량만 읽고, 저장하는 것은 줄을 펼쳤는지와 껐는지뿐입니다.

**앱을 다시 켰더니 전체 크기가 400k가 아니라 1000k로 나와요.**
첫 답변이 오기 전에는 Claude Code가 그렇게 알려 줄 때가 있습니다. 메시지를 보내고 답변이 오면 맞는 값으로 바뀝니다.
이미 40만 토큰을 넘은 대화를 다시 열었다면, 압축될 때까지 1000k가 맞습니다.
([공식 안내](https://code.claude.com/docs/en/model-config#sessions-that-run-past-400k-on-auto))

**`/context`와 숫자가 조금 달라요.**
첫 답변 전과 압축 직후에는 1~2k 크게 보일 수 있습니다. 데스크톱 앱에서 메시지를 되감은 직후에는 되감기 전 값이 남아 있을 수 있습니다. 둘 다 다음 답변이 오면 맞춰집니다.

**압축 기준에 닿지 않았는데 대화가 요약됐어요.**
20만 토큰이 넘는 대화를 1시간 가까이 그대로 두면 Claude Code가 미리 요약해 두었다가 다음 메시지부터 씁니다. 이 플러그인과는 관계없는 Claude Code의 기능입니다.
원하지 않으면 `~/.claude/settings.json`(Windows: `C:\Users\<사용자>\.claude\settings.json`)에 `"idleCompaction": false`를 넣으세요. 대신 오래 쉬었다 보내는 첫 메시지의 사용량이 커집니다.
2.1.349보다 오래된 버전에는 꺼 두어도 요약되는 오류가 있었습니다.
([설정 안내](https://code.claude.com/docs/en/settings-reference#idlecompaction) · [변경 기록](https://code.claude.com/docs/en/changelog))

**메시지를 보냈는데 한참 뒤에 시작돼요.**
토큰 계산 서버가 응답하지 않거나 몹시 느리면, 내역을 펼쳐 둔 대화방에서 한 번 수십 초 늦을 수 있습니다. 그 뒤에는 추정값으로 표시해 늦어지지 않습니다. 내역을 접어 두면 생기지 않습니다.

**하위 에이전트의 대화를 열면 어떻게 되나요?**
데스크톱 앱에서는 메인 대화의 값이 그대로 보입니다. 터미널에서는 하위 에이전트의 대화를 보는 동안 줄이 나오지 않습니다.

## 업데이트

기본 설정에서는 새 버전이 자동으로 설치되지 않습니다. 업데이트는 터미널에서 합니다.

1. 터미널을 엽니다. Windows는 시작 버튼을 누르고 `PowerShell`을 검색해 엽니다. Mac은 **터미널** 앱을 엽니다.
2. 아래 두 줄을 한 줄씩 붙여 넣고 Enter를 누릅니다.

   ```
   claude plugin marketplace update context-card
   claude plugin update context-card@context-card
   ```

3. Claude 앱을 완전히 종료했다가 다시 켭니다.

`claude` 명령을 찾을 수 없다고 나오면, 데스크톱 앱만 설치되어 있고 터미널용 Claude Code가 없는 것입니다.
[공식 설치 안내](https://code.claude.com/docs/en/quickstart)를 따라 설치한 뒤 다시 하세요.

자동으로 받고 싶다면 터미널에서 `claude`를 실행하고 `/plugin` → **Marketplaces** 탭 → **context-card**에서 자동 업데이트를 켭니다.
([공식 안내](https://code.claude.com/docs/en/plugins/install#turn-auto-update-on-or-off-for-a-marketplace))

## 삭제

- **데스크톱 앱:** **+** → **Plugins → Manage plugins(플러그인 관리)**, 또는 왼쪽 사이드바의 **Plugins(플러그인)** 나 **Customize**에서 context-card를 찾아 삭제합니다.
- **터미널:** 아래 두 줄을 실행합니다. 두 번째 줄은 마켓플레이스 등록까지 지웁니다.

  ```
  claude plugin uninstall context-card@context-card
  claude plugin marketplace remove context-card
  ```

## 개발용 파일

아래 파일은 코드를 고칠 때만 쓰입니다. 설치할 때 함께 받아지지만 실행되지 않으므로, 사용하는 분은 신경 쓰지 않아도 됩니다.

- `hooks/register.test.tsx`: 자동 테스트 (`claude plugin test <폴더>`로 실행)
- `tsconfig.json`: 코드 편집기의 타입 검사 설정
- `.gitignore`: 자동으로 생기는 파일을 저장소에서 제외
