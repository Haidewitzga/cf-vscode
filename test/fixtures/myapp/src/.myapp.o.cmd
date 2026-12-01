cmd_/home/user/crazyflie/workspace/apps/myapp/src/myapp.o := arm-none-eabi-gcc -Wp,-MD,/home/user/crazyflie/workspace/apps/myapp/src/.myapp.o.d     -I/home/user/crazyflie/workspace/apps/myapp/src -D__firmware__ -fno-exceptions -Wall -Wmissing-braces -fno-strict-aliasing -ffunction-sections -fdata-sections -Wdouble-promotion -std=gnu11 -DCRAZYFLIE_FW   -I/home/user/crazyflie/crazyflie-firmware/vendor/CMSIS/CMSIS/Core/Include   -I/home/user/crazyflie/crazyflie-firmware/vendor/CMSIS/CMSIS/DSP/Include   -I/home/user/crazyflie/crazyflie-firmware/vendor/libdw1000/inc   -I/home/user/crazyflie/crazyflie-firmware/vendor/FreeRTOS/include   -I/home/user/crazyflie/crazyflie-firmware/vendor/FreeRTOS/portable/GCC/ARM_CM4F   -I/home/user/crazyflie/crazyflie-firmware/src/config   -I/home/user/crazyflie/crazyflie-firmware/src/platform/interface   -I/home/user/crazyflie/crazyflie-firmware/src/deck/interface   -I/home/user/crazyflie/crazyflie-firmware/src/deck/drivers/interface   -I/home/user/crazyflie/crazyflie-firmware/src/drivers/interface   -I/home/user/crazyflie/crazyflie-firmware/src/drivers/bosch/interface   -I/home/user/crazyflie/crazyflie-firmware/src/drivers/esp32/interface   -I/home/user/crazyflie/crazyflie-firmware/src/hal/interface   -I/home/user/crazyflie/crazyflie-firmware/src/modules/interface   -I/home/user/crazyflie/crazyflie-firmware/src/modules/interface/kalman_core   -I/home/user/crazyflie/crazyflie-firmware/src/modules/interface/lighthouse   -I/home/user/crazyflie/crazyflie-firmware/src/modules/interface/outlierfilter   -I/home/user/crazyflie/crazyflie-firmware/src/modules/interface/cpx   -I/home/user/crazyflie/crazyflie-firmware/src/modules/interface/p2pDTR   -I/home/user/crazyflie/crazyflie-firmware/src/modules/interface/controller   -I/home/user/crazyflie/crazyflie-firmware/src/modules/interface/estimator   -I/home/user/crazyflie/crazyflie-firmware/src/utils/interface   -I/home/user/crazyflie/crazyflie-firmware/src/utils/interface/kve   -I/home/user/crazyflie/crazyflie-firmware/src/utils/interface/lighthouse   -I/home/user/crazyflie/crazyflie-firmware/src/utils/interface/tdoa   -I/home/user/crazyflie/crazyflie-firmware/src/lib/FatFS   -I/home/user/crazyflie/crazyflie-firmware/src/lib/CMSIS/STM32F4xx/Include   -I/home/user/crazyflie/crazyflie-firmware/src/lib/STM32_USB_Device_Library/Core/inc   -I/home/user/crazyflie/crazyflie-firmware/src/lib/STM32_USB_OTG_Driver/inc   -I/home/user/crazyflie/crazyflie-firmware/src/lib/STM32F4xx_StdPeriph_Driver/inc   -I/home/user/crazyflie/crazyflie-firmware/src/lib/vl53l1   -I/home/user/crazyflie/crazyflie-firmware/src/lib/vl53l1/core/inc   -I/home/user/crazyflie/workspace/apps/myapp/build/include/generated -fno-delete-null-pointer-checks -Wno-unused-but-set-variable -Wno-unused-const-variable -fomit-frame-pointer -fno-var-tracking-assignments -Wno-pointer-sign -fno-strict-overflow -fconserve-stack -Werror=implicit-int -Werror=date-time -DCC_HAVE_ASM_GOTO -mcpu=cortex-m4 -mthumb -mfloat-abi=hard -mfpu=fpv4-sp-d16 -g3 -fno-math-errno -DARM_MATH_CM4 -D__FPU_PRESENT=1 -mfp16-format=ieee -Wno-array-bounds -Wno-stringop-overread -Wno-stringop-overflow -DSTM32F4XX -DSTM32F40_41xxx -DHSE_VALUE=8000000 -DUSE_STDPERIPH_DRIVER -Os -Werror   -c -o /home/user/crazyflie/workspace/apps/myapp/src/myapp.o /home/user/crazyflie/workspace/apps/myapp/src/myapp.c

source_/home/user/crazyflie/workspace/apps/myapp/src/myapp.o := /home/user/crazyflie/workspace/apps/myapp/src/myapp.c

deps_/home/user/crazyflie/workspace/apps/myapp/src/myapp.o := \
  /usr/lib/gcc/arm-none-eabi/14.2.1/include/stdint.h \
  /home/user/crazyflie/crazyflie-firmware/vendor/FreeRTOS/include/FreeRTOS.h \
  /usr/lib/gcc/arm-none-eabi/14.2.1/include/stddef.h \
  /home/user/crazyflie/crazyflie-firmware/src/config/FreeRTOSConfig.h \
    $(wildcard include/config/h.h) \
    $(wildcard include/config/debug/queue/monitor.h) \
  /home/user/crazyflie/crazyflie-firmware/src/config/config.h \
    $(wildcard include/config/h/.h) \
    $(wildcard include/config/block/address.h) \
  /home/user/crazyflie/crazyflie-firmware/src/drivers/interface/nrf24l01.h \
  /usr/lib/gcc/arm-none-eabi/14.2.1/include/stdbool.h \
  /home/user/crazyflie/crazyflie-firmware/src/drivers/interface/nRF24L01reg.h \
  /home/user/crazyflie/crazyflie-firmware/src/config/trace.h \
  /home/user/crazyflie/crazyflie-firmware/src/hal/interface/usec_time.h \
  /home/user/crazyflie/crazyflie-firmware/src/utils/interface/cfassert.h \
  /home/user/crazyflie/crazyflie-firmware/vendor/FreeRTOS/include/projdefs.h \
  /home/user/crazyflie/crazyflie-firmware/vendor/FreeRTOS/include/portable.h \
  /home/user/crazyflie/crazyflie-firmware/vendor/FreeRTOS/include/deprecated_definitions.h \
  /home/user/crazyflie/crazyflie-firmware/vendor/FreeRTOS/portable/GCC/ARM_CM4F/portmacro.h \
  /home/user/crazyflie/crazyflie-firmware/vendor/FreeRTOS/include/mpu_wrappers.h \
  /home/user/crazyflie/crazyflie-firmware/vendor/FreeRTOS/include/task.h \
  /home/user/crazyflie/crazyflie-firmware/vendor/FreeRTOS/include/list.h \
  /home/user/crazyflie/crazyflie-firmware/src/utils/interface/debug.h \
    $(wildcard include/config/debug/print/on/uart1.h) \
  /home/user/crazyflie/crazyflie-firmware/src/config/config.h \
  /home/user/crazyflie/crazyflie-firmware/src/modules/interface/console.h \
  /home/user/crazyflie/crazyflie-firmware/src/utils/interface/eprintf.h \
  /usr/lib/gcc/arm-none-eabi/14.2.1/include/stdarg.h \
  /home/user/crazyflie/crazyflie-firmware/src/modules/interface/log.h \
    $(wildcard include/config/debug/log/enable.h) \
  /home/user/crazyflie/crazyflie-firmware/src/modules/interface/param.h \
  /home/user/crazyflie/crazyflie-firmware/src/modules/interface/param_logic.h \
  /home/user/crazyflie/crazyflie-firmware/src/modules/interface/crtp.h \

/home/user/crazyflie/workspace/apps/myapp/src/myapp.o: $(deps_/home/user/crazyflie/workspace/apps/myapp/src/myapp.o)

$(deps_/home/user/crazyflie/workspace/apps/myapp/src/myapp.o):
