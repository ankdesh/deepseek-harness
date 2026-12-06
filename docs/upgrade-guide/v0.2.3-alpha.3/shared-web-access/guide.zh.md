---
kind: upgrade-guide
description: 此分支的默认 Web 配置以共享浏览器身份替代令牌交换。
---

# 共享 Web 访问

[English](guide.md) | 中文

## 变更

ankdesh-dsh 的 Web bundle 现在输出普通入口 URL。浏览器和 Web API 客户端通过 Host 和 Origin 检查后使用同一个身份。默认配置不再发放登录 cookie，也不再提供 `/connect` 令牌交换。下游的自定义 Web bundle 可以加载 `@ankdesh/ankdesh-web-runtime/shared-access` 中的同一提供方。

## 迁移

1. 更新浏览器书签和 Web 客户端，使其使用输出的 URL。从使用共享访问的客户端中移除令牌和 cookie 交换。
2. 如果部署需要令牌登录或使用 `/connect`，请在升级前应用[令牌提供方补丁](../../../../packages/bundle/web-app/README.zh.md#use-this-package)。
3. 重启 Web 进程。在新的浏览器会话中打开输出的 URL，确认访问行为符合所选提供方。
