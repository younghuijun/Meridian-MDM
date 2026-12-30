package com.enterprise.mdm.version.event;

import lombok.Getter;
import org.springframework.context.ApplicationEvent;

/**
 * 版本生命周期事件（版本封版、版本旗标切换），供下游订阅服务解耦监听（重建 DB View / 推送 MQ 事件）
 */
@Getter
public class VersionLifecycleEvent extends ApplicationEvent {

    public enum Type {
        VERSION_COMMITTED,
        FLAG_CHANGED
    }

    private final Type type;
    private final String modelKey;
    private final String versionId;
    private final String flagName;
    private final String operator;

    public VersionLifecycleEvent(Object source, Type type, String modelKey, String versionId, String flagName, String operator) {
        super(source);
        this.type = type;
        this.modelKey = modelKey;
        this.versionId = versionId;
        this.flagName = flagName;
        this.operator = operator;
    }
}
