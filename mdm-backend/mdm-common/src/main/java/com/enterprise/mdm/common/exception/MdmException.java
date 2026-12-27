package com.enterprise.mdm.common.exception;

import lombok.Getter;

@Getter
public class MdmException extends RuntimeException {
    private final int code;

    public MdmException(String message) {
        super(message);
        this.code = 400;
    }

    public MdmException(int code, String message) {
        super(message);
        this.code = code;
    }
}
