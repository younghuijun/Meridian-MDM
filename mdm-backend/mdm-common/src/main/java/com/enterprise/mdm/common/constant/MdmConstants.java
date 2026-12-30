package com.enterprise.mdm.common.constant;

public final class MdmConstants {
    private MdmConstants() {}

    // 前端原型对齐的保留元数据字段
    public static final String FIELD_MEMBER_MUID = "$MemberMuid$";
    public static final String FIELD_VALIDATION_STATUS = "$ValidationStatus$";
    public static final String FIELD_VALIDATION_ISSUES = "$ValidationIssues$";
    public static final String FIELD_ANNOTATION_COUNT = "$AnnotationCount$";
    public static final String FIELD_INPUT_STATUS = "$InputStatus$";
    public static final String FIELD_REVISION_ID = "$RevisionId$";
    public static final String FIELD_VERSION_ID = "$VersionId$";
    public static final String FIELD_CREATED_BY = "$CreatedBy$";
    public static final String FIELD_CREATED_AT = "$CreatedAt$";
    public static final String FIELD_UPDATED_BY = "$UpdatedBy$";
    public static final String FIELD_UPDATED_AT = "$UpdatedAt$";
    public static final String FIELD_CODE = "Code";
    public static final String FIELD_NAME = "Name";
    public static final String FIELD_MEMBER_TYPE = "memberType";
    public static final String FIELD_IS_DELETED = "isDeleted";
    public static final String FIELD_ACTIVE_STATUS = "active_status";
    public static final String FIELD_MASKED_FIELDS = "$MaskedFields$";

    // 校验状态
    public static final String VAL_SUCCEEDED = "验证成功";
    public static final String VAL_WARN = "存在业务规则告警";
    public static final String VAL_FAILED = "校验失败";

    // 录入状态
    public static final String INPUT_PUBLISHED = "已发布";
    public static final String INPUT_PENDING = "待发布";
    public static final String INPUT_APPROVING = "审批中";

    // Redis 广播频道
    public static final String CHANNEL_RULE_RELOAD = "mdm:rule:reload";
    public static final String CHANNEL_META_RELOAD = "mdm:meta:reload";
}
