package com.enterprise.mdm.system.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.util.ArrayList;
import java.util.List;

@Data
@TableName("sys_org")
public class SysOrg {
    @TableId
    private String key;
    private String parentKey;
    private String title;
    private String code;
    private String orgType;
    private String leader;
    private Integer memberCount;
    private Integer sortOrder;

    @TableField(exist = false)
    private List<SysOrg> children = new ArrayList<>();
}
